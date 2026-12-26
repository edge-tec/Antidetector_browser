<?php
// ──────────────────────────────────────────────
// ProfileVault — Central Production Payment Gateway & Webhook API
// Supports: Bachs.io (app.bachs.io) + Stripe + In-House Direct-to-TrustWallet Multi-Crypto Gateway
// ──────────────────────────────────────────────

require_once __DIR__ . '/../helpers.php';
require_once __DIR__ . '/license.php';
require_once __DIR__ . '/../crypto/InHouseCryptoGateway.php';
require_once __DIR__ . '/../crypto/HdWalletSweepService.php';

$db = Database::getConnection();

// Helper: Ensure Cloud User USD Wallet & Ledger Tables Exist
function ensureUserWalletSchema(PDO $db): void {
    static $done = false;
    if ($done) return;
    try {
        $db->exec("
            CREATE TABLE IF NOT EXISTS `user_wallets` (
                `user_id` VARCHAR(64) NOT NULL PRIMARY KEY,
                `balance_usd` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                `updated_at` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        ");
        $db->exec("
            CREATE TABLE IF NOT EXISTS `user_wallet_ledger` (
                `id` VARCHAR(64) NOT NULL PRIMARY KEY,
                `user_id` VARCHAR(64) NOT NULL,
                `type` VARCHAR(40) NOT NULL,
                `amount_usd` DECIMAL(12,2) NOT NULL,
                `description` VARCHAR(255) NOT NULL DEFAULT '',
                `reference_id` VARCHAR(128) DEFAULT NULL,
                `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP,
                KEY `idx_uwl_user` (`user_id`, `created_at`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        ");
        $done = true;
    } catch (Throwable $e) {}
}

// Helper: Resolve Plan Total Price for Monthly vs Yearly Billing Cycle
function computePlanBillingAmount(array $plan, string $billingCycle = 'monthly'): array {
    $cycle = strtolower(trim($billingCycle));
    $isYearly = ($cycle === 'yearly' || $cycle === 'annual' || $cycle === 'year');
    $monthly = round((float)($plan['monthly_price'] ?? 0), 2);
    $rawYearly = (isset($plan['yearly_price']) && $plan['yearly_price'] !== '') ? round((float)$plan['yearly_price'], 2) : 0;
    if ($isYearly && $monthly > 0) {
        if ($rawYearly > $monthly * 2) {
            $annualTotal = $rawYearly;
        } else {
            $effectiveYearlyPerMo = ($rawYearly > 0 && $rawYearly < $monthly) ? $rawYearly : round($monthly * 0.8, 2);
            $annualTotal = round($effectiveYearlyPerMo * 12, 2);
        }
        return ['cycle' => 'yearly', 'amount' => $annualTotal, 'duration_days' => 365];
    }
    return ['cycle' => 'monthly', 'amount' => $monthly, 'duration_days' => 30];
}

// Helper: Fetch Gateway Configuration
function getPaymentGatewayConfig(PDO $db, string $key): ?array {
    $stmt = $db->prepare("SELECT * FROM payment_gateways WHERE gateway_key = ?");
    $stmt->execute([$key]);
    $gw = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$gw) return null;
    $gw['config'] = json_decode($gw['config_json'] ?? '{}', true) ?: [];
    return $gw;
}

// Helper: Call Stripe API with cURL
function callStripeApi(string $secretKey, string $endpoint, string $method = 'POST', array $data = []): array {
    $url = 'https://api.stripe.com/v1/' . ltrim($endpoint, '/');
    $ch = curl_init();
    
    $headers = [
        'Authorization: Bearer ' . trim($secretKey),
        'User-Agent: AntiProfiles-Stripe/1.0',
        'Content-Type: application/x-www-form-urlencoded'
    ];

    if ($method === 'POST') {
        curl_setopt($ch, CURLOPT_POST, true);
        curl_setopt($ch, CURLOPT_POSTFIELDS, http_build_query($data));
    } else {
        if (!empty($data)) {
            $url .= '?' . http_build_query($data);
        }
    }

    curl_setopt($ch, CURLOPT_URL, $url);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
    curl_setopt($ch, CURLOPT_TIMEOUT, 25);
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);

    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $curlError = curl_error($ch);
    curl_close($ch);

    if ($curlError) {
        return ['success' => false, 'error' => 'Stripe connection failed: ' . $curlError, 'httpCode' => $httpCode];
    }

    $json = json_decode($response, true);
    if ($httpCode >= 200 && $httpCode < 300 && $json) {
        return ['success' => true, 'data' => $json, 'httpCode' => $httpCode];
    }

    $errMsg = $json['error']['message'] ?? ('Stripe API returned error code ' . $httpCode);
    return ['success' => false, 'error' => $errMsg, 'data' => $json, 'httpCode' => $httpCode];
}

// Helper: Verify Stripe Webhook Cryptographic Signature
function verifyStripeWebhookSignature(string $rawPayload, string $sigHeader, string $secret): bool {
    if (empty($sigHeader) || empty($secret)) return false;

    $items = explode(',', $sigHeader);
    $timestamp = null;
    $signatures = [];

    foreach ($items as $item) {
        $parts = explode('=', trim($item), 2);
        if (count($parts) === 2) {
            if ($parts[0] === 't') {
                $timestamp = $parts[1];
            } elseif ($parts[0] === 'v1') {
                $signatures[] = $parts[1];
            }
        }
    }

    if (!$timestamp || empty($signatures)) return false;

    // Reject events older than 10 minutes (replay protection)
    if (abs(time() - (int)$timestamp) > 600) {
        return false;
    }

    $signedPayload = $timestamp . '.' . $rawPayload;
    $computedSig = hash_hmac('sha256', $signedPayload, trim($secret));

    foreach ($signatures as $sig) {
        if (hash_equals($computedSig, $sig)) {
            return true;
        }
    }
    return false;
}

// Helper: Call Bachs.io API (https://api.bachs.io or https://sandbox-api.bachs.io)
function callBachsApi(
    string $secretKey,
    string $endpoint,
    string $method = 'POST',
    array $data = [],
    bool $isTestMode = false,
    array $config = [],
    ?string $idempotencyKey = null
): array {
    $secret = trim($secretKey);
    if (stripos($secret, 'sk_live_') === 0) {
        $useSandbox = false;
    } elseif (stripos($secret, 'sk_sandbox_') === 0 || stripos($secret, 'sk_test_') === 0) {
        $useSandbox = true;
    } else {
        $useSandbox = $isTestMode;
    }
    $rawLiveUrl = rtrim(trim((string)($config['api_base_url'] ?? 'https://api.bachs.io')), '/');
    if ($rawLiveUrl === '' || stripos($rawLiveUrl, '://app.bachs.io') !== false) {
        $rawLiveUrl = 'https://api.bachs.io';
    }
    $rawSandboxUrl = rtrim(trim((string)($config['sandbox_api_base_url'] ?? 'https://sandbox-api.bachs.io')), '/');
    if ($rawSandboxUrl === '' || stripos($rawSandboxUrl, '://app.bachs.io') !== false) {
        $rawSandboxUrl = 'https://sandbox-api.bachs.io';
    }
    $baseUrl = $useSandbox ? $rawSandboxUrl : $rawLiveUrl;

    $url = $baseUrl . '/' . ltrim($endpoint, '/');
    $ch = curl_init();

    $headers = [
        'Authorization: Bearer ' . $secret,
        'Accept: application/json',
        'Content-Type: application/json',
        'User-Agent: AntiProfiles-Bachs/1.0'
    ];
    if ($idempotencyKey) {
        $headers[] = 'Idempotency-Key: ' . $idempotencyKey;
    }

    $upperMethod = strtoupper($method);
    if ($upperMethod === 'POST' || $upperMethod === 'PUT' || $upperMethod === 'PATCH') {
        curl_setopt($ch, CURLOPT_CUSTOMREQUEST, $upperMethod);
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($data, JSON_UNESCAPED_SLASHES));
    } elseif (!empty($data)) {
        $url .= (strpos($url, '?') === false ? '?' : '&') . http_build_query($data);
    }

    curl_setopt($ch, CURLOPT_URL, $url);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
    curl_setopt($ch, CURLOPT_TIMEOUT, 25);
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);

    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $curlError = curl_error($ch);
    curl_close($ch);

    if ($curlError) {
        return ['success' => false, 'error' => 'Bachs.io connection failed: ' . $curlError, 'httpCode' => $httpCode, 'baseUrl' => $baseUrl];
    }

    $json = json_decode((string)$response, true);
    if ($httpCode >= 200 && $httpCode < 300 && is_array($json)) {
        return ['success' => true, 'data' => $json, 'httpCode' => $httpCode, 'baseUrl' => $baseUrl];
    }

    $errMsg = 'Card gateway API returned HTTP ' . $httpCode;
    if (is_array($json)) {
        if (!empty($json['error']['message'])) {
            $errMsg = (string)$json['error']['message'];
        } elseif (!empty($json['error']) && is_string($json['error'])) {
            $errMsg = (string)$json['error'];
        } elseif (!empty($json['message'])) {
            $errMsg = is_array($json['message']) ? implode('; ', $json['message']) : (string)$json['message'];
        } elseif (!empty($json['detail'])) {
            $errMsg = is_array($json['detail']) ? json_encode($json['detail']) : (string)$json['detail'];
        } elseif (!empty($json['errors'])) {
            $errMsg = is_array($json['errors']) ? json_encode($json['errors']) : (string)$json['errors'];
        }
    } elseif (!empty($response)) {
        $snippet = trim(substr(strip_tags((string)$response), 0, 180));
        if ($snippet !== '') {
            $errMsg .= ' (' . $snippet . ')';
        }
    }
    return ['success' => false, 'error' => $errMsg, 'data' => $json, 'httpCode' => $httpCode, 'baseUrl' => $baseUrl];
}

// Helper: Verify Bachs.io Webhook Cryptographic HMAC-SHA256 Signature
// Supports X-Bachs-Signature / X-Bachs-Signature-V2 + X-Bachs-Timestamp ({timestamp}.{raw_body})
function verifyBachsWebhookSignature(
    string $rawPayload,
    string $sigHeader,
    string $timestampHeader,
    string $secret,
    int $toleranceSeconds = 600
): bool {
    $secret = trim($secret);
    $sigHeader = trim($sigHeader);
    $timestampHeader = trim($timestampHeader);
    if ($rawPayload === '' || $sigHeader === '' || $secret === '') {
        return false;
    }

    $timestamp = $timestampHeader;
    $candidateSigs = [];

    // Format A: Composite header like "t=1700000000,v1=abcdef..."
    if (strpos($sigHeader, '=') !== false && (strpos($sigHeader, ',') !== false || strpos($sigHeader, 'v1=') !== false || strpos($sigHeader, 't=') !== false)) {
        foreach (explode(',', $sigHeader) as $item) {
            $parts = explode('=', trim($item), 2);
            if (count($parts) === 2) {
                $k = strtolower(trim($parts[0]));
                $v = trim($parts[1]);
                if ($k === 't' && $v !== '') {
                    $timestamp = $v;
                } elseif (in_array($k, ['v1', 'v2', 'sha256', 'sig'], true) && $v !== '') {
                    $candidateSigs[] = $v;
                }
            }
        }
    } else {
        // Format B: Direct hex/base64 signature, optionally prefixed with "sha256=" or "v1="
        $cleanSig = preg_replace('/^(sha256=|v1=|v2=)/i', '', $sigHeader);
        if ($cleanSig !== '') {
            $candidateSigs[] = $cleanSig;
        }
    }

    if (empty($candidateSigs)) {
        return false;
    }

    // Replay attack protection when timestamp is supplied
    if ($timestamp !== '' && ctype_digit($timestamp) && $toleranceSeconds > 0) {
        if (abs(time() - (int)$timestamp) > $toleranceSeconds) {
            return false;
        }
    }

    // Expected HMACs: primary Bachs spec "{timestamp}.{raw_body}", plus raw-body fallback when no timestamp header is sent
    $expectedHexList = [];
    $expectedB64List = [];
    if ($timestamp !== '') {
        $signedMsg = $timestamp . '.' . $rawPayload;
        $expectedHexList[] = hash_hmac('sha256', $signedMsg, $secret);
        $expectedB64List[] = base64_encode(hash_hmac('sha256', $signedMsg, $secret, true));
    }
    $expectedHexList[] = hash_hmac('sha256', $rawPayload, $secret);
    $expectedB64List[] = base64_encode(hash_hmac('sha256', $rawPayload, $secret, true));

    foreach ($candidateSigs as $sig) {
        foreach ($expectedHexList as $expHex) {
            if (hash_equals(strtolower($expHex), strtolower($sig))) {
                return true;
            }
        }
        foreach ($expectedB64List as $expB64) {
            if (hash_equals($expB64, $sig)) {
                return true;
            }
        }
    }
    return false;
}

// Helper: Idempotent Payment & Subscription Processing
function processSuccessfulPayment(
    PDO $db,
    string $provider,
    string $eventId,
    string $eventType,
    string $invoiceIdOrNum,
    string $providerPaymentId,
    string $transactionId,
    float $amount,
    string $currency,
    ?array $metadata = []
): array {
    // 1. Idempotency Check: Was this webhook event already processed?
    $checkEvt = $db->prepare("SELECT id, status FROM payment_events WHERE provider = ? AND event_id = ?");
    $checkEvt->execute([$provider, $eventId]);
    $existingEvt = $checkEvt->fetch(PDO::FETCH_ASSOC);

    if ($existingEvt) {
        return [
            'success' => true,
            'idempotent' => true,
            'message' => 'Event already processed.'
        ];
    }

    // 2. Fetch the corresponding invoice (by id, invoice_number, or session/transaction_id)
    $invStmt = $db->prepare("SELECT * FROM invoices WHERE id = ? OR invoice_number = ? OR transaction_id = ? LIMIT 1");
    $invStmt->execute([$invoiceIdOrNum, $invoiceIdOrNum, $invoiceIdOrNum]);
    $invoice = $invStmt->fetch(PDO::FETCH_ASSOC);

    if (!$invoice) {
        // Log event as failed due to missing invoice
        $insEvt = $db->prepare("
            INSERT INTO payment_events (id, provider, event_id, event_type, invoice_id, payload, status, error_message, received_at, processed_at)
            VALUES (?, ?, ?, ?, ?, ?, 'failed', 'Invoice not found', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        ");
        $insEvt->execute([
            'pevt_' . bin2hex(random_bytes(8)),
            $provider,
            $eventId,
            $eventType,
            $invoiceIdOrNum,
            json_encode($metadata)
        ]);
        return ['success' => false, 'error' => 'Invoice not found: ' . $invoiceIdOrNum];
    }

    $userId = $invoice['user_id'];
    $planId = $invoice['plan_id'];

    // 3. Execute Atomic Database Updates
    $db->beginTransaction();
    try {
        // A. Record Webhook Event (Guarantees Idempotency)
        $pevtId = 'pevt_' . bin2hex(random_bytes(8));
        $insEvt = $db->prepare("
            INSERT INTO payment_events (id, provider, event_id, event_type, invoice_id, payload, status, received_at, processed_at)
            VALUES (?, ?, ?, ?, ?, ?, 'processed', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        ");
        $insEvt->execute([
            $pevtId,
            $provider,
            $eventId,
            $eventType,
            $invoice['id'],
            json_encode($metadata)
        ]);

        // Resolve exact gateway paid_at timestamp when provided (prevents clock skew on delayed verification)
        $rawPaidAt = (string)($metadata['paid_at'] ?? $metadata['paid_at_bachs'] ?? '');
        $paidAtSql = ($rawPaidAt !== '' && strtotime($rawPaidAt) !== false)
            ? date('Y-m-d H:i:s', strtotime($rawPaidAt))
            : date('Y-m-d H:i:s');

        // B. Update Invoice to 'paid'
        $updInv = $db->prepare("
            UPDATE invoices SET
                status = 'paid',
                paid_at = ?,
                transaction_id = ?,
                gateway = ?
            WHERE id = ?
        ");
        $updInv->execute([$paidAtSql, $transactionId, $provider, $invoice['id']]);

        // C. Record / Update Payment Record
        $payId = 'pay_' . bin2hex(random_bytes(8));
        $insPay = $db->prepare("
            INSERT INTO payments (id, user_id, invoice_id, package_id, transaction_id, provider_payment_id, amount, amount_cents, currency, gateway, status, payment_method, metadata, paid_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'paid', ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE status = 'paid', paid_at = VALUES(paid_at), transaction_id = VALUES(transaction_id), provider_payment_id = VALUES(provider_payment_id)
        ");
        $insPay->execute([
            $payId,
            $userId,
            $invoice['id'],
            $planId,
            $transactionId,
            $providerPaymentId,
            $amount,
            (int)round($amount * 100),
            $currency,
            $provider,
            $metadata['payment_method'] ?? 'card',
            json_encode($metadata),
            $paidAtSql,
            $paidAtSql
        ]);

        // D. Resolve Plan Details (Wallet Deposit, Proxy Store Wallet Top-Up, or Subscription Plan)
        $invMetaDecoded = json_decode((string)($invoice['metadata'] ?? ''), true);
        if (!is_array($invMetaDecoded)) $invMetaDecoded = [];
        $durationDays = (int)($invMetaDecoded['duration_days'] ?? ($invMetaDecoded['subscription']['duration_days'] ?? 30));
        if ($durationDays < 1 || $durationDays > 3650) $durationDays = 30;

        $isUserWalletDeposit = ($planId === 'wallet_deposit');
        $isProxyWalletTopup = ($planId === 'proxy_wallet_topup' || strpos((string)$planId, 'proxy_wallet') === 0);

        if ($isUserWalletDeposit) {
            ensureUserWalletSchema($db);
            $creditUsd = round((float)$amount, 2);
            $db->prepare("
                INSERT INTO `user_wallets` (`user_id`, `balance_usd`) VALUES (?, ?)
                ON DUPLICATE KEY UPDATE `balance_usd` = `balance_usd` + VALUES(`balance_usd`), `updated_at` = CURRENT_TIMESTAMP
            ")->execute([$userId, $creditUsd]);
            try {
                $db->prepare("
                    INSERT INTO `user_wallet_ledger` (`id`, `user_id`, `type`, `amount_usd`, `description`, `reference_id`, `created_at`)
                    VALUES (?, ?, 'deposit', ?, ?, ?, CURRENT_TIMESTAMP)
                ")->execute([
                    'uwl_' . bin2hex(random_bytes(8)),
                    $userId,
                    $creditUsd,
                    'Wallet Deposit via ' . strtoupper($provider) . ' (' . $invoice['invoice_number'] . ')',
                    $invoice['invoice_number']
                ]);
            } catch (Throwable $le) {}

            $plan = ['id' => 'wallet_deposit', 'name' => 'Account Wallet Deposit ($' . number_format($creditUsd, 2) . ')'];
            $newExpiry = null;
            $targetDeviceLimit = 1;
        } elseif ($isProxyWalletTopup) {
            $db->exec("
                CREATE TABLE IF NOT EXISTS `proxy_store_wallets` (
                    `user_id` VARCHAR(64) NOT NULL PRIMARY KEY,
                    `balance_usd` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                    `updated_at` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
                )
            ");
            $db->prepare("
                INSERT INTO `proxy_store_wallets` (`user_id`, `balance_usd`) VALUES (?, ?)
                ON DUPLICATE KEY UPDATE `balance_usd` = `balance_usd` + VALUES(`balance_usd`)
            ")->execute([$userId, round((float)$amount, 2)]);

            $plan = ['id' => $planId, 'name' => 'Proxy Store Wallet Top-Up'];
            $newExpiry = date('Y-m-d H:i:s', strtotime('+30 days'));
            $targetDeviceLimit = 1;
        } else {
        $planStmt = $db->prepare("SELECT * FROM pricing_plans WHERE id = ?");
        $planStmt->execute([$planId]);
        $plan = $planStmt->fetch(PDO::FETCH_ASSOC) ?: [
            'id' => $planId,
            'name' => ucfirst(str_replace('plan_', '', $planId)),
            'profile_limit' => 25,
            'team_limit' => 2
        ];

        // E. Activate / Extend User Subscription (preserves remaining days on same-plan renewal)
        $subStmt = $db->prepare("SELECT * FROM subscriptions WHERE user_id = ? FOR UPDATE");
        $subStmt->execute([$userId]);
        $sub = $subStmt->fetch(PDO::FETCH_ASSOC);

        $newExpiry = date('Y-m-d H:i:s', strtotime("+{$durationDays} days"));
        $targetDeviceLimit = (int)($plan['team_limit'] ?? 2);

        if (!$sub) {
            $subId = 'sub_' . $userId;
            $insSub = $db->prepare("
                INSERT INTO subscriptions (id, user_id, plan_id, status, starts_at, expires_at, grace_period_days, device_limit)
                VALUES (?, ?, ?, 'active', CURRENT_TIMESTAMP, ?, 3, ?)
            ");
            $insSub->execute([$subId, $userId, $planId, $newExpiry, $targetDeviceLimit]);
        } else {
            // If renewing the same active non-expired plan, extend from current expiry; on upgrade or expired, start fresh
            if ($sub['status'] === 'active' && !empty($sub['expires_at']) && strtotime($sub['expires_at']) > time() && ($sub['plan_id'] === $planId)) {
                $newExpiry = date('Y-m-d H:i:s', strtotime($sub['expires_at'] . " +{$durationDays} days"));
            }
            $updSub = $db->prepare("
                UPDATE subscriptions SET
                    plan_id = ?,
                    status = 'active',
                    expires_at = ?,
                    device_limit = ?,
                    updated_at = CURRENT_TIMESTAMP
                WHERE user_id = ?
            ");
            $updSub->execute([$planId, $newExpiry, $targetDeviceLimit, $userId]);
        }

        }
        // F. Bump User Auth Version for Real-time Sync
        $db->prepare("UPDATE users SET auth_version = auth_version + 1 WHERE id = ?")->execute([$userId]);
        $verStmt = $db->prepare("SELECT auth_version FROM users WHERE id = ?");
        $verStmt->execute([$userId]);
        $newVer = (int)($verStmt->fetchColumn() ?: 1);

        // G. Log Admin / System Audit Log
        logAdminAction('system', 'payment-gateway', 'PAYMENT_RECEIVED', $userId, "Gateway: $provider, Amount: $$amount, Invoice: {$invoice['invoice_number']}, Plan: $planId");

        // H. Broadcast Real-Time Events (Web + Desktop Clients)
        publishRealtimeEvent($db, $userId, 'payment.completed', [
            'type' => 'payment.completed',
            'userId' => $userId,
            'invoiceId' => $invoice['id'],
            'invoiceNumber' => $invoice['invoice_number'],
            'planId' => $planId,
            'planName' => $plan['name'],
            'amount' => $amount,
            'currency' => $currency,
            'expiresAt' => $newExpiry,
            'timestamp' => date('c')
        ], null, $newVer);

        publishRealtimeEvent($db, $userId, 'subscription.updated', [
            'type' => 'subscription.updated',
            'userId' => $userId,
            'planId' => $planId,
            'status' => 'active',
            'expiresAt' => $newExpiry,
            'deviceLimit' => $targetDeviceLimit,
            'version' => $newVer,
            'timestamp' => date('c')
        ], null, $newVer);

        publishRealtimeEvent($db, $userId, 'device.limit.updated', [
            'type' => 'device.limit.updated',
            'userId' => $userId,
            'deviceLimit' => $targetDeviceLimit,
            'version' => $newVer,
            'timestamp' => date('c')
        ], null, $newVer);

        // I. Send Purchase Confirmation & Invoice Email
        try {
            $uStmt = $db->prepare("SELECT id, name, email, referred_by_affiliate_id, referred_by_click_id FROM users WHERE id = ?");
            $uStmt->execute([$userId]);
            $userRow = $uStmt->fetch(PDO::FETCH_ASSOC);
            if ($userRow && !empty($userRow['email'])) {
                sendPurchaseConfirmationEmailPhp($userId, $userRow['name'] ?? 'Customer', $userRow['email'], [
                    'plan_name' => $plan['name'],
                    'amount' => $amount,
                    'currency' => $currency,
                    'transaction_id' => $transactionId ?: $invoice['invoice_number'],
                    'purchase_date' => date('Y-m-d H:i:s T'),
                    'profile_limit' => $plan['profile_limit'] ?? 10
                ]);
            }

            // J. CPA Affiliate Conversion & Referral Commission Tracking
            $refAffId = $userRow['referred_by_affiliate_id'] ?? ($metadata['aff_id'] ?? null);
            $refClickId = $userRow['referred_by_click_id'] ?? ($metadata['click_id'] ?? null);

            // Fallback: If no click_id, search for recent click by affiliate
            if (!empty($refAffId) && empty($refClickId)) {
                $lastClkStmt = $db->prepare("SELECT click_id, offer_id FROM affiliate_clicks WHERE affiliate_id = ? ORDER BY created_at DESC LIMIT 1");
                $lastClkStmt->execute([$refAffId]);
                $lastClk = $lastClkStmt->fetch(PDO::FETCH_ASSOC);
                if ($lastClk) {
                    $refClickId = $lastClk['click_id'];
                }
            }

            if (!empty($refAffId)) {
                $offerId = 'offer_main_saas';
                if (!empty($refClickId)) {
                    $cOfferStmt = $db->prepare("SELECT offer_id FROM affiliate_clicks WHERE click_id = ?");
                    $cOfferStmt->execute([$refClickId]);
                    $cOffer = $cOfferStmt->fetch(PDO::FETCH_ASSOC);
                    if ($cOffer && !empty($cOffer['offer_id'])) {
                        $offerId = $cOffer['offer_id'];
                    }
                }

                $offStmt = $db->prepare("SELECT * FROM affiliate_offers WHERE id = ?");
                $offStmt->execute([$offerId]);
                $offer = $offStmt->fetch(PDO::FETCH_ASSOC);

                $commission = 0.0;
                if ($offer) {
                    if ($offer['payout_type'] === 'fixed') {
                        $commission = (float)($offer['fixed_payout_usd'] ?? 0);
                    } else {
                        $rate = (float)($offer['revshare_percent'] ?? $offer['commission_rate'] ?? 15);
                        $commission = round($amount * ($rate / 100), 2);
                    }
                } else {
                    $commission = round($amount * 0.15, 2);
                }

                $conversionId = 'conv_' . round(microtime(true) * 1000) . '_' . substr(bin2hex(random_bytes(4)), 0, 8);
                $convClickId = $refClickId ?: ('clk_' . round(microtime(true) * 1000) . '_' . substr(bin2hex(random_bytes(4)), 0, 8));

                $insConv = $db->prepare("
                    INSERT INTO affiliate_conversions (
                        conversion_id, click_id, affiliate_id, offer_id, user_id,
                        order_amount, payout_amount, currency, status, idempotency_key, created_at
                    ) VALUES (
                        ?, ?, ?, ?, ?,
                        ?, ?, ?, 'approved', ?, CURRENT_TIMESTAMP
                    )
                    ON DUPLICATE KEY UPDATE payout_amount = VALUES(payout_amount)
                ");
                $insConv->execute([
                    $conversionId, $convClickId, $refAffId, $offerId, $userId,
                    $amount, $commission, $currency, 'inv_' . $invoice['id']
                ]);

                // Mark click as converted
                if (!empty($refClickId)) {
                    $db->prepare("UPDATE affiliate_clicks SET converted = 1, conversion_id = ?, conversion_at = CURRENT_TIMESTAMP WHERE click_id = ?")->execute([$conversionId, $refClickId]);
                }

                if ($offer) {
                    $db->prepare("UPDATE affiliate_offers SET total_conversions = total_conversions + 1 WHERE id = ?")->execute([$offer['id']]);
                }

                // Dispatch S2S Postback if configured
                $pbStmt = $db->prepare("SELECT * FROM affiliate_postback_configs WHERE affiliate_id = ? AND is_active = 1 LIMIT 1");
                $pbStmt->execute([$refAffId]);
                $pbCfg = $pbStmt->fetch(PDO::FETCH_ASSOC);

                if ($pbCfg && !empty($pbCfg['postback_url'])) {
                    $renderedUrl = str_ireplace(
                        ['{CLICK_ID}', '{AFFILIATE_ID}', '{OFFER_ID}', '{CONVERSION_ID}', '{STATUS}', '{PAYOUT}', '{AMOUNT}'],
                        [urlencode($convClickId), urlencode($refAffId), urlencode($offerId), urlencode($conversionId), 'approved', urlencode($commission), urlencode($amount)],
                        $pbCfg['postback_url']
                    );

                    $ch = curl_init($renderedUrl);
                    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
                    curl_setopt($ch, CURLOPT_TIMEOUT, 6);
                    curl_setopt($ch, CURLOPT_USERAGENT, 'AntiProfiles-CPA-Postback/1.0');
                    $pbResp = curl_exec($ch);
                    $pbHttpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
                    $pbErr = curl_error($ch);
                    curl_close($ch);

                    $pbStatus = ($pbHttpCode >= 200 && $pbHttpCode < 300) ? 'confirmed' : 'failed';
                    $pbId = 'pb_' . round(microtime(true) * 1000) . '_' . substr(bin2hex(random_bytes(4)), 0, 7);

                    $db->prepare("
                        INSERT INTO affiliate_postbacks (
                            id, conversion_id, click_id, affiliate_id, url, http_method, http_status,
                            response_body, status, error_message, last_attempt_at, created_at
                        ) VALUES (
                            ?, ?, ?, ?, ?, 'GET', ?,
                            ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
                        )
                    ")->execute([
                        $pbId, $conversionId, $convClickId, $refAffId, $renderedUrl, $pbHttpCode ?: null,
                        substr($pbResp ?: '', 0, 500), $pbStatus, $pbErr ?: null
                    ]);
                }
            }
        } catch (Throwable $affEx) {
            error_log("[AntiProfiles Affiliate Conversion Error] " . $affEx->getMessage());
        }

        $db->commit();
        try {
            sendTelegramAdminAlert('payments', '💳 New Payment Confirmed!', [
                'Invoice' => $invoice['invoice_number'],
                'Plan' => $plan['name'],
                'Amount' => '$' . number_format((float)$amount, 2) . ' ' . strtoupper($currency),
                'Gateway' => strtoupper($gateway),
                'User ID' => $invoice['user_id']
            ]);
        } catch (Throwable $e) {}
        return [
            'success' => true,
            'invoice' => $invoice['invoice_number'],
            'plan' => $plan['name'],
            'expiresAt' => $newExpiry
        ];
    } catch (Throwable $e) {
        if ($db->inTransaction()) $db->rollBack();
        return ['success' => false, 'error' => 'Failed to process payment: ' . $e->getMessage()];
    }
}

/**
 * Verify an In-House Direct-to-TrustWallet invoice on-chain and immediately
 * activate the user's subscription package upon confirmation.
 */
function verifyAndActivateInHouseCryptoInvoice(PDO $db, array $inv, string $submittedTxHash = ''): array {
    if (in_array(strtolower((string)$inv['status']), ['paid', 'completed'], true)) {
        return [
            'success' => true,
            'status' => 'paid',
            'confirmed' => true,
            'packageActivated' => true,
            'invoiceNumber' => $inv['invoice_number'],
            'txHash' => $inv['transaction_id'] ?? '',
            'message' => 'Payment already confirmed and package active.'
        ];
    }

    $meta = json_decode((string)($inv['metadata'] ?? '{}'), true) ?: [];
    $cryptoMeta = $meta['inhouse_crypto'] ?? null;
    if (!$cryptoMeta || empty($cryptoMeta['wallet']) || empty($cryptoMeta['networkId'])) {
        return ['success' => false, 'status' => 'pending', 'confirmed' => false, 'error' => 'Invoice is not an In-House Direct-to-TrustWallet crypto invoice.'];
    }

    $gw = getPaymentGatewayConfig($db, 'crypto');
    $gwConfig = $gw['config'] ?? [];
    $net = InHouseCryptoGateway::resolveNetwork($gwConfig, (string)$cryptoMeta['networkId']);
    if (!$net) {
        return ['success' => false, 'status' => 'failed', 'confirmed' => false, 'error' => 'Unsupported crypto network in invoice metadata.'];
    }

    $isHdMode = (($cryptoMeta['mode'] ?? '') === 'hd_sweep');
    $wallet = (string)($cryptoMeta['depositAddress'] ?? $cryptoMeta['wallet']);
    $treasuryWallet = (string)($cryptoMeta['treasuryWallet'] ?? $cryptoMeta['wallet']);
    $expectedAmount = (float)($cryptoMeta['expectedCryptoAmount'] ?? 0);
    $txHash = trim($submittedTxHash ?: ($cryptoMeta['txHash'] ?? ''));

    // Auto-detect incoming transfer without requiring user to paste TxHash
    $hdBalanceFunded = null;
    if ($txHash === '') {
        $createdTs = strtotime((string)($inv['created_at'] ?? 'now')) ?: time();
        $detected = InHouseCryptoGateway::autoDetectIncomingTx($net, $wallet, $expectedAmount, $createdTs);
        if ($detected) {
            $txHash = $detected;
        } elseif ($isHdMode) {
            // Dedicated per-order HD address: check exact on-chain balance directly via RPC
            $balCheck = HdWalletSweepService::checkDedicatedHdAddressBalance($net, $wallet, $expectedAmount);
            if (!empty($balCheck['txHash'])) {
                $txHash = (string)$balCheck['txHash'];
            } elseif (!empty($balCheck['funded'])) {
                $hdBalanceFunded = $balCheck;
                $txHash = (string)($balCheck['syntheticRef'] ?? ('hd_' . $inv['invoice_number']));
            }
        }
    }

    if ($txHash === '') {
        return [
            'success' => true,
            'status' => 'pending',
            'confirmed' => false,
            'packageActivated' => false,
            'mode' => $isHdMode ? 'hd_sweep' : 'direct',
            'confirmations' => 0,
            'requiredConfirmations' => (int)$net['confirmations'],
            'invoiceNumber' => $inv['invoice_number'],
            'payAddress' => $wallet,
            'payAmount' => $cryptoMeta['expectedCryptoAmount'],
            'message' => $isHdMode
                ? 'Waiting for incoming payment to dedicated HD deposit address...'
                : 'Waiting for incoming payment to Trust Wallet...'
        ];
    }

    // Replay protection: ensure this TxHash was never used to pay a different invoice
    $dupStmt = $db->prepare("SELECT invoice_id FROM payments WHERE transaction_id = ? LIMIT 1");
    $dupStmt->execute([$txHash]);
    $existingPay = $dupStmt->fetch(PDO::FETCH_ASSOC);
    if ($existingPay && ($existingPay['invoice_id'] ?? '') !== $inv['id']) {
        return [
            'success' => false,
            'status' => 'failed',
            'confirmed' => false,
            'error' => 'Transaction hash has already been claimed by another invoice.'
        ];
    }

    // Persist detected/submitted txHash into invoice metadata for background cron continuation
    if (($cryptoMeta['txHash'] ?? '') !== $txHash) {
        $meta['inhouse_crypto']['txHash'] = $txHash;
        $db->prepare("UPDATE invoices SET metadata = ? WHERE id = ?")->execute([json_encode($meta), $inv['id']]);
    }

    if ($hdBalanceFunded !== null) {
        $verify = [
            'confirmed' => true,
            'status' => 'confirmed',
            'confirmations' => (int)$net['confirmations'],
            'received' => (float)$hdBalanceFunded['balance'],
            'txHash' => $txHash,
            'reason' => 'Confirmed on dedicated HD deposit address via RPC balance check'
        ];
    } else {
        $verify = InHouseCryptoGateway::verifyTxHash($net, $txHash, $wallet, $expectedAmount);
    }

    if (!empty($verify['confirmed'])) {
        $eventId = 'inhouse_' . $net['network'] . '_' . strtolower($txHash);
        $activation = processSuccessfulPayment(
            $db,
            'inhouse_crypto',
            $eventId,
            'crypto.inhouse.confirmed',
            (string)$inv['id'],
            $txHash,
            $txHash,
            (float)$inv['amount'],
            (string)($inv['currency'] ?: 'USD'),
            [
                'provider' => $isHdMode ? 'inhouse_hd_sweep' : 'inhouse_trustwallet',
                'networkId' => $net['id'],
                'network' => $net['network'],
                'symbol' => $net['symbol'],
                'depositAddress' => $wallet,
                'trustWallet' => $treasuryWallet,
                'expectedCryptoAmount' => $expectedAmount,
                'receivedCryptoAmount' => $verify['received'] ?? $expectedAmount,
                'confirmations' => $verify['confirmations'] ?? (int)$net['confirmations'],
                'txHash' => $txHash
            ]
        );

        if (!empty($activation['success'])) {
            $sweepResult = null;
            if ($isHdMode) {
                $sweepResult = HdWalletSweepService::markConfirmedAndAutoSweep(
                    $db,
                    $gwConfig,
                    $net,
                    (string)$inv['invoice_number'],
                    $txHash,
                    (float)($verify['received'] ?? $expectedAmount)
                );
                if (!empty($sweepResult['swept'])) {
                    try {
                        sendTelegramAdminAlert('sweeps', '🔐 HD Crypto Auto-Swept to Trust Wallet!', [
                            'Invoice' => $inv['invoice_number'],
                            'Asset' => strtoupper((string)$net['symbol']) . ' (' . strtoupper((string)$net['network']) . ')',
                            'Swept Amount' => $sweepResult['sweptAmount'] ?? ($verify['received'] ?? $expectedAmount),
                            'Trust Wallet' => $sweepResult['treasuryWallet'] ?? $treasuryWallet,
                            'Sweep Tx' => $sweepResult['sweepTxHash'] ?? ''
                        ]);
                    } catch (Throwable $e) {}
                }
            }

            return [
                'success' => true,
                'status' => 'paid',
                'confirmed' => true,
                'packageActivated' => true,
                'mode' => $isHdMode ? 'hd_sweep' : 'direct',
                'invoiceNumber' => $inv['invoice_number'],
                'txHash' => $txHash,
                'confirmations' => $verify['confirmations'] ?? (int)$net['confirmations'],
                'requiredConfirmations' => (int)$net['confirmations'],
                'plan' => $activation['plan'] ?? null,
                'expiresAt' => $activation['expiresAt'] ?? null,
                'sweep' => $sweepResult,
                'message' => $isHdMode
                    ? 'Payment confirmed, package activated immediately, and auto-sweep to Trust Wallet triggered!'
                    : 'Payment confirmed directly in Trust Wallet and subscription package activated immediately!'
            ];
        }

        return [
            'success' => false,
            'status' => 'confirming',
            'confirmed' => false,
            'error' => $activation['error'] ?? 'Failed to activate subscription after confirmation.'
        ];
    }

    return [
        'success' => true,
        'status' => $verify['status'] ?? 'confirming',
        'confirmed' => false,
        'packageActivated' => false,
        'mode' => $isHdMode ? 'hd_sweep' : 'direct',
        'invoiceNumber' => $inv['invoice_number'],
        'txHash' => $txHash,
        'confirmations' => (int)($verify['confirmations'] ?? 0),
        'requiredConfirmations' => (int)$net['confirmations'],
        'receivedCrypto' => $verify['received'] ?? 0,
        'expectedCrypto' => $expectedAmount,
        'reason' => $verify['reason'] ?? 'Awaiting blockchain confirmations'
    ];
}

/**
 * Background Cron Sweep: Scans all pending In-House Crypto invoices (last 24h),
 * auto-detects incoming payments, activates user packages immediately, and
 * retries any pending HD auto-sweeps to Trust Wallet.
 */
function runInHouseCryptoAutoConfirmCron(PDO $db): array {
    $summary = ['checked' => 0, 'activated' => 0, 'confirming' => 0, 'sweeps' => ['attempted' => 0, 'swept' => 0, 'failed' => 0, 'errors' => []], 'errors' => []];
    try {
        $stmt = $db->prepare("
            SELECT * FROM invoices
            WHERE gateway = 'crypto'
              AND status = 'pending'
              AND created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
            ORDER BY created_at DESC
            LIMIT 50
        ");
        $stmt->execute();
        $pending = $stmt->fetchAll(PDO::FETCH_ASSOC);

        foreach ($pending as $inv) {
            $meta = json_decode((string)($inv['metadata'] ?? '{}'), true) ?: [];
            if (empty($meta['inhouse_crypto'])) {
                continue;
            }
            $summary['checked']++;
            $res = verifyAndActivateInHouseCryptoInvoice($db, $inv);
            if (!empty($res['packageActivated'])) {
                $summary['activated']++;
            } elseif (($res['status'] ?? '') === 'confirming' || ($res['status'] ?? '') === 'detected') {
                $summary['confirming']++;
            } elseif (empty($res['success']) && !empty($res['error'])) {
                $summary['errors'][] = $inv['invoice_number'] . ': ' . $res['error'];
            }
        }

        // Retry any confirmed/failed HD sweeps to Trust Wallet
        $gw = getPaymentGatewayConfig($db, 'crypto');
        if ($gw && !empty($gw['config'])) {
            $summary['sweeps'] = HdWalletSweepService::retryPendingSweeps($db, $gw['config']);
        }
    } catch (Throwable $e) {
        $summary['errors'][] = $e->getMessage();
    }
    return $summary;
}

// Allow cron.php or internal scripts to load payment helpers without running HTTP router
if (defined('PAYMENTS_LIB_ONLY') && PAYMENTS_LIB_ONLY) {
    return;
}

// ──────────────────────────────────────────────
// API REQUEST DISPATCHER
// ──────────────────────────────────────────────
$action = trim(explode('?', (string)($_GET['action'] ?? ''))[0], '/');

try {
    ensureDatabaseTablesExist($db);
    // Ensure newer columns exist on existing production tables (compatible with both MySQL 8.0 and MariaDB)
    $ensureCol = function(PDO $pdo, string $table, string $col, string $definition): void {
        try {
            $chk = $pdo->query("SHOW COLUMNS FROM `{$table}` LIKE " . $pdo->quote($col));
            if ($chk && !$chk->fetch()) {
                $pdo->exec("ALTER TABLE `{$table}` ADD COLUMN `{$col}` {$definition}");
            }
        } catch (Throwable $e) {}
    };
    $ensureCol($db, 'invoices', 'amount_cents', 'INT NOT NULL DEFAULT 0');
    $ensureCol($db, 'invoices', 'gateway', 'VARCHAR(50) DEFAULT NULL');
    $ensureCol($db, 'invoices', 'transaction_id', 'VARCHAR(100) DEFAULT NULL');
    $ensureCol($db, 'invoices', 'metadata', 'TEXT DEFAULT NULL');
    $ensureCol($db, 'invoices', 'expires_at', 'DATETIME DEFAULT NULL');
    $ensureCol($db, 'invoices', 'paid_at', 'DATETIME DEFAULT NULL');

    $ensureCol($db, 'payments', 'invoice_id', 'VARCHAR(100) DEFAULT NULL');
    $ensureCol($db, 'payments', 'package_id', 'VARCHAR(100) DEFAULT NULL');
    $ensureCol($db, 'payments', 'transaction_id', 'VARCHAR(191) DEFAULT NULL');
    $ensureCol($db, 'payments', 'provider_payment_id', 'VARCHAR(191) DEFAULT NULL');
    $ensureCol($db, 'payments', 'amount_cents', 'INT NOT NULL DEFAULT 0');
    $ensureCol($db, 'payments', 'gateway', 'VARCHAR(50) DEFAULT NULL');
    $ensureCol($db, 'payments', 'payment_method', 'VARCHAR(50) DEFAULT NULL');
    $ensureCol($db, 'payments', 'metadata', 'TEXT DEFAULT NULL');
    $ensureCol($db, 'payments', 'paid_at', 'DATETIME DEFAULT NULL');

switch ($action) {

    // ── 1. Get Enabled Public Gateways (No Secrets or Merchant Details Exposing) ──
    case 'public-gateways':
        $stmt = $db->prepare("SELECT gateway_key, name, is_enabled, is_test_mode, public_key, currency, config_json FROM payment_gateways WHERE is_enabled = 1");
        $stmt->execute();
        $gateways = $stmt->fetchAll(PDO::FETCH_ASSOC);

        // Fallback: If no gateway is explicitly marked is_enabled=1 yet, fetch all available seeded gateways
        if (empty($gateways)) {
            $stmt = $db->prepare("SELECT gateway_key, name, is_enabled, is_test_mode, public_key, currency, config_json FROM payment_gateways ORDER BY id ASC");
            $stmt->execute();
            $gateways = $stmt->fetchAll(PDO::FETCH_ASSOC);
        }

        $cardCount = 0;
        foreach ($gateways as $g) {
            if (in_array($g['gateway_key'], ['stripe', 'bachs'], true)) {
                $cardCount++;
            }
        }

        $result = [];
        foreach ($gateways as $gw) {
            $conf = json_decode($gw['config_json'] ?? '{}', true) ?: [];
            $gk = $gw['gateway_key'];
            if ($gk === 'crypto') {
                $displayName = 'Pay with Cryptocurrency';
                $displayDesc = 'USDT (TRC20/BEP20/ERC20), Bitcoin, Ethereum, Solana';
            } elseif ($gk === 'bachs') {
                $displayName = 'Pay with Card';
                $displayDesc = $cardCount > 1
                    ? 'Visa, Mastercard, Global Debit & Credit Cards • Instant Checkout'
                    : 'Visa, Mastercard, Credit & Debit Cards • Instant Activation';
            } elseif ($gk === 'stripe') {
                $displayName = $cardCount > 1 ? 'Pay with Card / Express Wallet' : 'Pay with Card';
                $displayDesc = 'Credit & Debit Cards, Apple Pay, Google Pay';
            } else {
                $displayName = 'Pay with Card';
                $displayDesc = 'Secure Online Card Payment';
            }

            $result[] = [
                'gateway_key' => $gk,
                'key' => $gk,
                'name' => $displayName,
                'display_name' => $displayName,
                'description' => $displayDesc,
                'is_enabled' => (bool)$gw['is_enabled'],
                'is_test_mode' => (bool)$gw['is_test_mode'],
                'isTestMode' => (bool)$gw['is_test_mode'],
                'currency' => $gw['currency'] ?: 'USD',
                'supportedCoins' => $conf['supported_coins'] ?? ['BTC', 'USDT', 'ETH', 'USDC'],
                'minAmount' => (float)($conf['min_amount'] ?? 5.0)
            ];
        }
        respondJson([
            'success' => true,
            'data' => $result,
            'gateways' => $result
        ]);
        break;

    // ── 2. Create Checkout Session / Order ──
    case 'create-checkout':
        $user = getAuthenticatedUser();
        if (!$user) {
            respondJson(['success' => false, 'error' => 'Authentication required. Please sign in.'], 401);
        }

        $input = json_decode(file_get_contents('php://input'), true) ?? $_POST;
        $planId = trim($input['plan_id'] ?? $input['planId'] ?? '');
        $gatewayKey = trim($input['gateway'] ?? 'stripe');

        if (!$planId) {
            respondJson(['success' => false, 'error' => 'Plan selection is required.'], 400);
        }

        $billingCycleInput = strtolower(trim((string)($input['billing_cycle'] ?? $input['billingCycle'] ?? 'monthly')));
        $durationDays = 30;
        $billingCycleResolved = 'monthly';

        // Fetch Plan Details (Account Wallet Deposit, Proxy Store Wallet Top-Up, or Subscription Plan)
        if ($planId === 'wallet_deposit') {
            $depositUsd = round((float)($input['amount'] ?? $input['amount_usd'] ?? $input['amountUsd'] ?? 50.00), 2);
            if ($depositUsd < 1.00 || $depositUsd > 10000.00) {
                respondJson(['success' => false, 'error' => 'Wallet deposit amount must be between $1.00 and $10,000.00 USD.'], 400);
            }
            $plan = [
                'id' => 'wallet_deposit',
                'name' => 'Account Wallet Deposit ($' . number_format($depositUsd, 2) . ')',
                'monthly_price' => $depositUsd,
                'yearly_price' => $depositUsd
            ];
            $amount = $depositUsd;
        } elseif ($planId === 'proxy_wallet_topup') {
            $topupUsd = round((float)($input['amount'] ?? $input['amount_usd'] ?? $input['amountUsd'] ?? 20.00), 2);
            if ($topupUsd < 5.00 || $topupUsd > 2000.00) {
                respondJson(['success' => false, 'error' => 'Proxy Wallet top-up must be between $5.00 and $2000.00.'], 400);
            }
            $plan = [
                'id' => 'proxy_wallet_topup',
                'name' => "Proxy Wallet Top-Up (\${$topupUsd})",
                'monthly_price' => $topupUsd,
                'yearly_price' => $topupUsd
            ];
            $amount = $topupUsd;
        } else {
            $planStmt = $db->prepare("SELECT * FROM pricing_plans WHERE id = ?");
            $planStmt->execute([$planId]);
            $plan = $planStmt->fetch(PDO::FETCH_ASSOC);

            if (!$plan) {
                respondJson(['success' => false, 'error' => 'Selected pricing plan is invalid.'], 404);
            }
            $calc = computePlanBillingAmount($plan, $billingCycleInput);
            $billingCycleResolved = $calc['cycle'];
            $durationDays = $calc['duration_days'];
            $amount = $calc['amount'];
            if ($amount <= 0) {
                respondJson(['success' => false, 'error' => 'Selected plan is free and does not require checkout.'], 400);
            }
        }

        $amountCents = (int)round($amount * 100);

        // Fetch Gateway Configuration
        $gw = getPaymentGatewayConfig($db, $gatewayKey);
        if (!$gw || !$gw['is_enabled']) {
            respondJson(['success' => false, 'error' => "Payment gateway '{$gatewayKey}' is currently unavailable or disabled by administrator."], 400);
        }

        // Generate Unique Invoice
        $invId = 'inv_' . bin2hex(random_bytes(8));
        $invNumber = 'INV-' . date('Y') . '-' . strtoupper(bin2hex(random_bytes(3)));
        $baseInvMeta = [
            'billing_cycle' => $billingCycleResolved,
            'duration_days' => $durationDays,
            'plan_name' => $plan['name'] ?? $planId
        ];

        $insInv = $db->prepare("
            INSERT INTO invoices (id, invoice_number, user_id, plan_id, amount, amount_cents, currency, status, gateway, metadata, created_at, expires_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, CURRENT_TIMESTAMP, DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 2 HOUR))
        ");
        $insInv->execute([
            $invId,
            $invNumber,
            $user['id'],
            $planId,
            $amount,
            $amountCents,
            $gw['currency'] ?: 'USD',
            $gatewayKey,
            json_encode($baseInvMeta)
        ]);

        // Route to Provider Implementation
        if ($gatewayKey === 'stripe') {
            $secretKey = trim($gw['secret_key'] ?? '');
            
            $baseUrl = defined('APP_BASE_URL') && APP_BASE_URL ? APP_BASE_URL : ((isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] === 'on' ? 'https' : 'https') . '://' . ($_SERVER['HTTP_HOST'] ?? 'antiprofiles.com'));
            $successUrl = rtrim($baseUrl, '/') . '/?payment_status=success&invoice=' . $invNumber . '&session_id={CHECKOUT_SESSION_ID}#pricing';
            $cancelUrl = rtrim($baseUrl, '/') . '/?payment_status=cancelled&invoice=' . $invNumber . '#pricing';

            // If Secret Key is not configured or placeholder in test mode
            if (!$secretKey || strpos($secretKey, 'placeholder') !== false || strlen($secretKey) < 15) {
                if (!empty($gw['is_test_mode'])) {
                    // Sandbox / Demo mode activation using canonical processSuccessfulPayment()
                    $res = processSuccessfulPayment(
                        $db,
                        'stripe',
                        'stripe_sandbox_' . $invId,
                        'checkout.session.completed',
                        $invNumber,
                        'cs_sandbox_' . bin2hex(random_bytes(6)),
                        'pi_sandbox_' . bin2hex(random_bytes(6)),
                        $amount,
                        strtoupper($gw['currency'] ?: 'USD'),
                        ['payment_method' => 'card', 'sandbox' => true, 'customer_email' => $user['email'] ?? '']
                    );

                    respondJson([
                        'success' => true,
                        'type' => 'redirect',
                        'gateway' => 'stripe',
                        'sandbox' => true,
                        'invoiceNumber' => $invNumber,
                        'checkout_url' => $successUrl . '&sandbox=1',
                        'checkoutUrl' => $successUrl . '&sandbox=1',
                        'amount' => $amount,
                        'currency' => $gw['currency'] ?: 'USD',
                        'message' => 'Test payment completed successfully! Your subscription plan is now active.',
                        'result' => $res
                    ]);
                } else {
                    respondJson(['success' => false, 'error' => 'Card payment gateway is not configured yet. Please configure live API keys in Admin Panel -> Payment Gateways.'], 400);
                }
            }

            $checkoutData = [
                'payment_method_types' => ['card'],
                'mode' => 'payment',
                'customer_email' => $user['email'],
                'client_reference_id' => $invNumber,
                'line_items' => [
                    [
                        'price_data' => [
                            'currency' => strtolower($gw['currency'] ?: 'usd'),
                            'product_data' => [
                                'name' => ($planId === 'wallet_deposit' || $planId === 'proxy_wallet_topup')
                                    ? ('AntiProfiles ' . $plan['name'])
                                    : ('AntiProfiles ' . $plan['name'] . ' (' . ucfirst($billingCycleResolved) . ' Subscription)'),
                                'description' => ($planId === 'wallet_deposit')
                                    ? 'Instant USD wallet deposit for plans & add-ons'
                                    : 'Anti-detect browser profiles & fingerprints quota',
                            ],
                            'unit_amount' => $amountCents,
                        ],
                        'quantity' => 1,
                    ]
                ],
                'metadata' => [
                    'user_id' => $user['id'],
                    'invoice_id' => $invId,
                    'invoice_number' => $invNumber,
                    'plan_id' => $planId,
                ],
                'success_url' => $successUrl,
                'cancel_url' => $cancelUrl
            ];

            $stripeRes = callStripeApi($secretKey, 'checkout/sessions', 'POST', $checkoutData);
            if (!$stripeRes['success']) {
                if (!empty($gw['is_test_mode'])) {
                    respondJson([
                        'success' => true,
                        'type' => 'redirect',
                        'gateway' => 'stripe',
                        'invoiceNumber' => $invNumber,
                        'checkout_url' => $successUrl . '&sandbox=1',
                        'checkoutUrl' => $successUrl . '&sandbox=1',
                        'amount' => $amount,
                        'currency' => $gw['currency'] ?: 'USD',
                        'message' => 'Test Mode Checkout: ' . ($stripeRes['error'] ?? '')
                    ]);
                } else {
                    respondJson(['success' => false, 'error' => 'Card Checkout generation failed: ' . $stripeRes['error']], 400);
                }
            }

            $session = $stripeRes['data'];
            if (!empty($session['id'])) {
                $db->prepare("UPDATE invoices SET transaction_id = ? WHERE id = ?")->execute([$session['id'], $invId]);
            }
            respondJson([
                'success' => true,
                'type' => 'redirect',
                'gateway' => 'stripe',
                'invoiceNumber' => $invNumber,
                'checkout_url' => $session['url'] ?? '',
                'checkoutUrl' => $session['url'] ?? '',
                'sessionId' => $session['id'] ?? '',
                'amount' => $amount,
                'currency' => $gw['currency'] ?: 'USD'
            ]);
        } elseif ($gatewayKey === 'bachs') {
            $secretKey = trim($gw['secret_key'] ?? '');
            $bachsCfg = is_array($gw['config']) ? $gw['config'] : [];
            $isSandbox = !empty($gw['is_test_mode']);
            $currency = strtoupper(trim((string)($gw['currency'] ?: 'USD')));

            $baseUrl = defined('APP_BASE_URL') && APP_BASE_URL
                ? APP_BASE_URL
                : ((isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] === 'on' ? 'https' : 'https') . '://' . ($_SERVER['HTTP_HOST'] ?? 'antiprofiles.com'));
            $successUrl = rtrim($baseUrl, '/') . '/?payment_status=success&gateway=bachs&invoice=' . urlencode($invNumber) . '#pricing';
            $cancelUrl = rtrim($baseUrl, '/') . '/?payment_status=cancelled&gateway=bachs&invoice=' . urlencode($invNumber) . '#pricing';

            // Sandbox Demo fallback when Secret Key is not entered yet in Test Mode
            if (!$secretKey || strpos($secretKey, 'placeholder') !== false || strlen($secretKey) < 12) {
                if ($isSandbox) {
                    $res = processSuccessfulPayment(
                        $db,
                        'bachs',
                        'bachs_sandbox_' . $invId,
                        'collection.succeeded',
                        $invNumber,
                        'bsess_sandbox_' . bin2hex(random_bytes(6)),
                        'btx_sandbox_' . bin2hex(random_bytes(6)),
                        $amount,
                        $currency,
                        ['payment_method' => 'bachs_sandbox', 'sandbox' => true, 'customer_email' => $user['email'] ?? '']
                    );
                    respondJson([
                        'success' => true,
                        'type' => 'redirect',
                        'gateway' => 'bachs',
                        'sandbox' => true,
                        'invoiceNumber' => $invNumber,
                        'checkout_url' => $successUrl . '&sandbox=1',
                        'checkoutUrl' => $successUrl . '&sandbox=1',
                        'amount' => $amount,
                        'currency' => $currency,
                        'message' => 'Test payment completed successfully! Your subscription plan is now active.',
                        'result' => $res
                    ]);
                } else {
                    respondJson([
                        'success' => false,
                        'error' => 'Card payment API key is not configured yet. Please configure live credentials in Admin Panel → Payment Gateways.'
                    ], 400);
                }
            }

            // Build rich Subscription & Invoice details so Bachs.io checkout + dashboard display them clearly
            $checkoutEndpoint = '/' . ltrim(trim((string)($bachsCfg['checkout_endpoint'] ?? '/v1/checkout-sessions')), '/');
            $productIdsMap = is_array($bachsCfg['product_ids'] ?? null) ? $bachsCfg['product_ids'] : [];
            $envPrefix = $isSandbox ? 'sandbox' : 'live';
            $amountStr = number_format($amount, 2, '.', '');
            $planName = trim((string)($plan['name'] ?? $planId));
            $billingCycle = strtolower(trim((string)($input['billing_cycle'] ?? $input['billingCycle'] ?? $plan['billing_cycle'] ?? 'monthly')));
            $cycleLabel = ($billingCycle === 'yearly' || $billingCycle === 'annual') ? 'Yearly' : 'Monthly';
            $durationDays = (int)($plan['duration_days'] ?? ($cycleLabel === 'Yearly' ? 365 : 30));
            $maxProfiles = (int)($plan['max_profiles'] ?? $plan['profile_limit'] ?? 50);
            $maxDevices = (int)($plan['max_devices'] ?? $plan['device_limit'] ?? 3);

            $planSummary = "AntiProfiles {$planName} ({$cycleLabel} Subscription • {$durationDays} Days • {$maxProfiles} Profiles • Invoice {$invNumber})";
            $planCacheKey = "{$envPrefix}:{$planId}:{$billingCycle}:{$amountStr}:{$currency}";
            $mappedProductId = trim((string)(
                $productIdsMap[$planCacheKey]
                ?? $productIdsMap[$planId]
                ?? ($bachsCfg['default_product_id'] ?? '')
            ));

            // Proactively auto-create & cache a Bachs.io Catalog Product so the hosted checkout page
            // and Bachs.io merchant dashboard display full Subscription Plan & Invoice details instead of a blank amount
            if ($mappedProductId === '') {
                $productDesc = "AntiProfiles {$planName} — {$cycleLabel} Subscription ({$durationDays} days). Includes up to {$maxProfiles} isolated browser profiles & {$maxDevices} devices.";
                $prodPayload = [
                    'name' => "AntiProfiles {$planName} ({$cycleLabel} Subscription)",
                    'description' => $productDesc,
                    'type' => !empty($bachsCfg['enable_recurring']) ? 'recurring' : 'one_time',
                    'pricing' => [
                        'amount' => $amountStr,
                        'currency' => $currency
                    ],
                    'metadata' => [
                        'plan_id' => (string)$planId,
                        'plan_name' => $planName,
                        'billing_cycle' => $billingCycle,
                        'duration_days' => (string)$durationDays,
                        'max_profiles' => (string)$maxProfiles,
                        'max_devices' => (string)$maxDevices
                    ]
                ];

                $prodCreate = callBachsApi($secretKey, '/v1/products', 'POST', $prodPayload, $isSandbox, $bachsCfg, 'prod_' . substr(hash('sha256', $planCacheKey), 0, 16));
                if (!$prodCreate['success'] && $prodPayload['type'] === 'recurring') {
                    // Fallback to one_time product if recurring requires extra interval config on merchant account
                    $prodPayload['type'] = 'one_time';
                    $prodCreate = callBachsApi($secretKey, '/v1/products', 'POST', $prodPayload, $isSandbox, $bachsCfg, 'prod1_' . substr(hash('sha256', $planCacheKey), 0, 16));
                }

                if ($prodCreate['success'] && !empty($prodCreate['data'])) {
                    $pData = is_array($prodCreate['data']['data'] ?? null) ? $prodCreate['data']['data'] : $prodCreate['data'];
                    $autoProdId = trim((string)($pData['id'] ?? $pData['product_id'] ?? ''));
                    if ($autoProdId !== '') {
                        $mappedProductId = $autoProdId;
                        // Persist product ID mapping in payment_gateways.config_json so subsequent orders reuse it instantly
                        try {
                            $productIdsMap[$planCacheKey] = $autoProdId;
                            $bachsCfg['product_ids'] = $productIdsMap;
                            $db->prepare("UPDATE payment_gateways SET config_json = ?, updated_at = CURRENT_TIMESTAMP WHERE gateway_key = 'bachs'")
                               ->execute([json_encode($bachsCfg)]);
                        } catch (Throwable $cacheErr) {}
                    }
                }
            }

            $bachsPayload = [
                'reference' => $invNumber,
                'description' => $planSummary,
                'customer' => [
                    'email' => (string)($user['email'] ?? ''),
                    'name' => (string)($user['name'] ?? 'AntiProfiles Customer')
                ],
                'success_url' => $successUrl,
                'cancel_url' => $cancelUrl,
                'metadata' => [
                    'user_id' => (string)$user['id'],
                    'customer_email' => (string)($user['email'] ?? ''),
                    'invoice_id' => $invId,
                    'invoice_number' => $invNumber,
                    'plan_id' => (string)$planId,
                    'plan_name' => $planName,
                    'billing_cycle' => $billingCycle,
                    'duration_days' => (string)$durationDays,
                    'max_profiles' => (string)$maxProfiles,
                    'max_devices' => (string)$maxDevices,
                    'subscription_summary' => $planSummary
                ]
            ];

            if ($mappedProductId !== '') {
                $bachsPayload['product_cart'] = [
                    [
                        'product_id' => $mappedProductId,
                        'quantity' => 1
                    ]
                ];
            } else {
                $bachsPayload['pricing'] = [
                    'amount' => $amountStr,
                    'currency' => $currency
                ];
            }

            $bachsRes = callBachsApi($secretKey, $checkoutEndpoint, 'POST', $bachsPayload, $isSandbox, $bachsCfg, 'chk_' . $invId);

            // Safety fallback: if Bachs strict schema rejects extra top-level fields (description/reference), retry cleanly
            if (!$bachsRes['success'] && in_array((int)($bachsRes['httpCode'] ?? 0), [400, 422], true)) {
                $errLower = strtolower((string)($bachsRes['error'] ?? '') . ' ' . json_encode($bachsRes['data'] ?? []));
                if (strpos($errLower, 'description') !== false || strpos($errLower, 'reference') !== false || strpos($errLower, 'unknown') !== false || strpos($errLower, 'additional') !== false) {
                    $retryPayload = $bachsPayload;
                    if (strpos($errLower, 'description') !== false || strpos($errLower, 'additional') !== false || strpos($errLower, 'unknown') !== false) {
                        unset($retryPayload['description']);
                    }
                    if (strpos($errLower, 'reference') !== false) {
                        unset($retryPayload['reference']);
                    }
                    $bachsRes = callBachsApi($secretKey, $checkoutEndpoint, 'POST', $retryPayload, $isSandbox, $bachsCfg, 'chk2_' . $invId);
                }
            }

            if (!$bachsRes['success']) {
                // Return HTTP 400 (never 502) so Nginx/Cloudflare does not replace JSON with an HTML 502 Bad Gateway page
                respondJson([
                    'success' => false,
                    'error' => 'Card checkout session could not be created: ' . ($bachsRes['error'] ?? 'Please verify API credentials and gateway mode.'),
                    'httpCode' => $bachsRes['httpCode'] ?? 0,
                    'details' => $bachsRes['data'] ?? null
                ], 400);
            }

            $respData = $bachsRes['data'];
            $inner = is_array($respData['data'] ?? null) ? $respData['data'] : $respData;
            $checkoutUrl = (string)($inner['checkout_url'] ?? $inner['url'] ?? $inner['payment_url'] ?? $respData['checkout_url'] ?? $respData['url'] ?? '');
            $sessionId = (string)($inner['checkout_id'] ?? $inner['id'] ?? $inner['session_id'] ?? $inner['checkout_session_id'] ?? $inner['payment_id'] ?? $inner['reference'] ?? $respData['checkout_id'] ?? $respData['id'] ?? '');

            if ($checkoutUrl === '') {
                respondJson([
                    'success' => false,
                    'error' => 'Payment gateway did not return a checkout URL. Please check gateway configuration in Admin Panel.',
                    'response' => $respData
                ], 400);
            }

            $bachsMeta = [
                'bachs' => [
                    'session_id' => $sessionId,
                    'product_id' => $mappedProductId,
                    'reference' => (string)($inner['reference'] ?? $invNumber),
                    'checkout_url' => $checkoutUrl,
                    'environment' => $isSandbox ? 'sandbox' : 'live',
                    'api_base_url' => $bachsRes['baseUrl'] ?? ''
                ],
                'subscription' => [
                    'invoice_number' => $invNumber,
                    'plan_id' => (string)$planId,
                    'plan_name' => $planName,
                    'billing_cycle' => $billingCycle,
                    'duration_days' => $durationDays,
                    'max_profiles' => $maxProfiles,
                    'max_devices' => $maxDevices,
                    'description' => $planSummary
                ]
            ];
            $db->prepare("UPDATE invoices SET transaction_id = ?, metadata = ? WHERE id = ?")
               ->execute([$sessionId ?: $invNumber, json_encode($bachsMeta), $invId]);

            respondJson([
                'success' => true,
                'type' => 'redirect',
                'gateway' => 'bachs',
                'invoiceNumber' => $invNumber,
                'planName' => $planName,
                'billingCycle' => $billingCycle,
                'description' => $planSummary,
                'productId' => $mappedProductId,
                'checkout_url' => $checkoutUrl,
                'checkoutUrl' => $checkoutUrl,
                'sessionId' => $sessionId,
                'amount' => $amount,
                'currency' => $currency
            ]);
        } elseif ($gatewayKey === 'crypto') {
            $cryptoApiKey = trim($gw['secret_key'] ?? '');
            $provider = strtolower(trim((string)($gw['config']['provider'] ?? 'inhouse')));
            $networkInput = trim((string)($input['network'] ?? $input['network_id'] ?? $input['coin'] ?? 'usdt-tron'));

            // Optional legacy NOWPayments mode ONLY if explicitly configured with provider='nowpayments' + API key
            if ($cryptoApiKey && $provider === 'nowpayments') {
                $coin = $input['coin'] ?? 'USDT';
                $ch = curl_init('https://api.nowpayments.io/v1/payment');
                $payload = json_encode([
                    'price_amount' => $amount,
                    'price_currency' => strtolower($gw['currency'] ?: 'usd'),
                    'pay_currency' => strtolower($coin),
                    'order_id' => $invNumber,
                    'order_description' => 'ProfileVault ' . $plan['name'] . ' Plan',
                    'ipn_callback_url' => (isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] === 'on' ? 'https' : 'http') . '://' . ($_SERVER['HTTP_HOST'] ?? 'antiprofiles.com') . '/api/payments/crypto/webhook'
                ]);

                curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
                curl_setopt($ch, CURLOPT_POST, true);
                curl_setopt($ch, CURLOPT_POSTFIELDS, $payload);
                curl_setopt($ch, CURLOPT_HTTPHEADER, [
                    'x-api-key: ' . $cryptoApiKey,
                    'Content-Type: application/json'
                ]);
                $resp = curl_exec($ch);
                curl_close($ch);

                $json = json_decode($resp, true);
                if (!empty($json['pay_address'])) {
                    respondJson([
                        'success' => true,
                        'gateway' => 'crypto',
                        'provider' => 'nowpayments',
                        'invoiceNumber' => $invNumber,
                        'payAddress' => $json['pay_address'],
                        'payAmount' => $json['pay_amount'] ?? $amount,
                        'payCoin' => strtoupper($coin),
                        'paymentId' => $json['payment_id'] ?? '',
                        'qrUrl' => "https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=" . urlencode($json['pay_address']),
                        'expiresAt' => date('Y-m-d H:i:s', strtotime('+2 hours'))
                    ]);
                }
            }

            // Default: In-House Direct-to-TrustWallet Multi-Crypto Gateway (Zero 3rd-party fees, auto-confirm + instant package activation)
            $net = InHouseCryptoGateway::resolveNetwork($gw['config'], $networkInput);
            if (!$net) {
                respondJson(['success' => false, 'error' => "Unsupported crypto network: {$networkInput}"], 400);
            }

            $useHdMode = HdWalletSweepService::isHdModeEnabled($gw['config'], $net);
            $trustWallet = trim((string)$net['wallet']);
            if ($trustWallet === '' && $useHdMode) {
                $derivedTreasury = HdWalletSweepService::deriveTreasuryAddresses($gw['config']);
                if (!empty($derivedTreasury['success'])) {
                    $trustWallet = ($net['network'] === 'tron')
                        ? trim((string)($derivedTreasury['tron'] ?? ''))
                        : trim((string)($derivedTreasury['evm'] ?? ''));
                    if ($trustWallet !== '') {
                        $net['wallet'] = $trustWallet;
                    }
                }
            }
            if ($trustWallet === '') {
                respondJson([
                    'success' => false,
                    'error' => "Trust Wallet address is not configured for {$net['label']}. Please configure it in Admin → Payment Gateways → Crypto."
                ], 400);
            }

            $rateUsd = InHouseCryptoGateway::getUsdPrice($net['symbol']);
            $expiresAt = date('Y-m-d H:i:s', strtotime('+2 hours'));

            if ($useHdMode) {
                // Dedicated per-order HD deposit address -> exact amount (no micro-tag needed)
                $displayDecimals = min((int)$net['decimals'], 6);
                $expectedCryptoAmount = number_format($amount / max(0.00000001, $rateUsd), $displayDecimals, '.', '');
                try {
                    $hdAlloc = HdWalletSweepService::allocateDepositAddress(
                        $db,
                        $gw['config'],
                        $net,
                        $invId,
                        $invNumber,
                        (string)$user['id'],
                        $expectedCryptoAmount
                    );
                } catch (Throwable $hdErr) {
                    respondJson(['success' => false, 'error' => 'HD Deposit Address allocation failed: ' . $hdErr->getMessage()], 500);
                }

                $payAddress = $hdAlloc['depositAddress'];
                $inhouseMeta = [
                    'billing_cycle' => $billingCycleResolved,
                    'duration_days' => $durationDays,
                    'plan_name' => $plan['name'] ?? $planId,
                    'inhouse_crypto' => [
                        'mode' => 'hd_sweep',
                        'provider' => 'inhouse_hd_sweep',
                        'networkId' => $net['id'],
                        'network' => $net['network'],
                        'label' => $net['label'],
                        'symbol' => $net['symbol'],
                        'standard' => $net['standard'],
                        'contract' => $net['contract'],
                        'wallet' => $payAddress,
                        'depositAddress' => $payAddress,
                        'treasuryWallet' => $trustWallet,
                        'derivationIndex' => $hdAlloc['derivationIndex'],
                        'derivationPath' => $hdAlloc['derivationPath'],
                        'expectedCryptoAmount' => $expectedCryptoAmount,
                        'rateUsd' => $rateUsd,
                        'confirmationsRequired' => (int)$net['confirmations'],
                        'expiresAt' => $expiresAt
                    ]
                ];

                $db->prepare("UPDATE invoices SET metadata = ? WHERE id = ?")->execute([json_encode($inhouseMeta), $invId]);

                respondJson([
                    'success' => true,
                    'gateway' => 'crypto',
                    'provider' => 'inhouse_hd_sweep',
                    'mode' => 'hd_sweep',
                    'invoiceNumber' => $invNumber,
                    'payAddress' => $payAddress,
                    'payAmount' => $expectedCryptoAmount,
                    'payCoin' => $net['symbol'],
                    'networkId' => $net['id'],
                    'network' => $net['network'],
                    'networkLabel' => $net['label'],
                    'standard' => $net['standard'],
                    'contract' => $net['contract'],
                    'rateUsd' => $rateUsd,
                    'amountUsd' => $amount,
                    'requiredConfirmations' => (int)$net['confirmations'],
                    'qrUrl' => "https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=" . urlencode($payAddress),
                    'expiresAt' => $expiresAt,
                    'verifyEndpoint' => '/api/payments.php?action=crypto/verify',
                    'instructions' => "Send exact {$expectedCryptoAmount} {$net['symbol']} ({$net['label']}) to your dedicated order deposit address above. Payment confirms automatically, activates your package immediately, and auto-sweeps to treasury."
                ]);
            }

            // Fallback: Direct-to-TrustWallet mode (when signer_url is not configured or for BTC/SOL)
            $expectedCryptoAmount = InHouseCryptoGateway::computeUniqueCryptoAmount($amount, $rateUsd, (int)$net['decimals'], $invNumber);

            $inhouseMeta = [
                'billing_cycle' => $billingCycleResolved,
                'duration_days' => $durationDays,
                'plan_name' => $plan['name'] ?? $planId,
                'inhouse_crypto' => [
                    'mode' => 'direct',
                    'provider' => 'inhouse_trustwallet',
                    'networkId' => $net['id'],
                    'network' => $net['network'],
                    'label' => $net['label'],
                    'symbol' => $net['symbol'],
                    'standard' => $net['standard'],
                    'contract' => $net['contract'],
                    'wallet' => $trustWallet,
                    'treasuryWallet' => $trustWallet,
                    'expectedCryptoAmount' => $expectedCryptoAmount,
                    'rateUsd' => $rateUsd,
                    'confirmationsRequired' => (int)$net['confirmations'],
                    'expiresAt' => $expiresAt
                ]
            ];

            $db->prepare("UPDATE invoices SET metadata = ? WHERE id = ?")->execute([json_encode($inhouseMeta), $invId]);

            respondJson([
                'success' => true,
                'gateway' => 'crypto',
                'provider' => 'inhouse_trustwallet',
                'mode' => 'direct',
                'invoiceNumber' => $invNumber,
                'payAddress' => $trustWallet,
                'payAmount' => $expectedCryptoAmount,
                'payCoin' => $net['symbol'],
                'networkId' => $net['id'],
                'network' => $net['network'],
                'networkLabel' => $net['label'],
                'standard' => $net['standard'],
                'contract' => $net['contract'],
                'rateUsd' => $rateUsd,
                'amountUsd' => $amount,
                'requiredConfirmations' => (int)$net['confirmations'],
                'qrUrl' => "https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=" . urlencode($trustWallet),
                'expiresAt' => $expiresAt,
                'verifyEndpoint' => '/api/payments.php?action=crypto/verify',
                'instructions' => "Send exact {$expectedCryptoAmount} {$net['symbol']} ({$net['label']}) to the Trust Wallet address above. Payment confirms automatically on-chain and activates your package immediately."
            ]);
        } else {
            respondJson(['success' => false, 'error' => "Unsupported gateway: {$gatewayKey}"], 400);
        }
        break;

    // ── 3. Check Payment & Invoice Status ──
    case 'status':
        $invNumber = $_GET['invoice'] ?? $_GET['invoice_id'] ?? '';
        if (!$invNumber) {
            respondJson(['success' => false, 'error' => 'Invoice parameter is required.'], 400);
        }

        $stmt = $db->prepare("SELECT * FROM invoices WHERE invoice_number = ? OR id = ?");
        $stmt->execute([$invNumber, $invNumber]);
        $inv = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$inv) {
            respondJson(['success' => false, 'error' => 'Invoice not found.'], 404);
        }

        respondJson([
            'success' => true,
            'invoice' => [
                'id' => $inv['id'],
                'invoiceNumber' => $inv['invoice_number'],
                'status' => $inv['status'],
                'amount' => (float)$inv['amount'],
                'currency' => $inv['currency'],
                'planId' => $inv['plan_id'],
                'gateway' => $inv['gateway'],
                'paidAt' => $inv['paid_at'],
                'createdAt' => $inv['created_at']
            ]
        ]);
        break;

    // ── 4. Official Stripe Webhook Handler ──
    case 'stripe/webhook':
    case 'stripe-webhook':
        $rawPayload = file_get_contents('php://input');
        $sigHeader = $_SERVER['HTTP_STRIPE_SIGNATURE'] ?? '';

        $gw = getPaymentGatewayConfig($db, 'stripe');
        if (!$gw || empty($gw['webhook_secret'])) {
            http_response_code(400);
            respondJson(['success' => false, 'error' => 'Stripe webhook secret is not configured in Admin Control Panel.'], 400);
        }

        // Cryptographic Signature Verification
        if (!verifyStripeWebhookSignature($rawPayload, $sigHeader, $gw['webhook_secret'])) {
            http_response_code(400);
            respondJson(['success' => false, 'error' => 'Invalid or forged Stripe webhook signature.'], 400);
        }

        $event = json_decode($rawPayload, true);
        if (!$event || empty($event['type'])) {
            http_response_code(400);
            respondJson(['success' => false, 'error' => 'Invalid JSON webhook payload.'], 400);
        }

        $eventId = $event['id'] ?? ('evt_' . bin2hex(random_bytes(8)));
        $eventType = $event['type'];
        $obj = $event['data']['object'] ?? [];

        if ($eventType === 'checkout.session.completed' || $eventType === 'checkout.session.async_payment_succeeded') {
            $invoiceNumber = $obj['client_reference_id'] ?? ($obj['metadata']['invoice_number'] ?? ($obj['metadata']['invoice_id'] ?? ($obj['id'] ?? '')));
            $transactionId = $obj['payment_intent'] ?? $obj['id'] ?? '';
            $amount = ($obj['amount_total'] ?? 0) / 100;
            $currency = strtoupper($obj['currency'] ?? 'USD');

            $res = processSuccessfulPayment(
                $db,
                'stripe',
                $eventId,
                $eventType,
                $invoiceNumber,
                $obj['id'] ?? '',
                $transactionId,
                $amount,
                $currency,
                ['payment_method' => 'card', 'customer_email' => $obj['customer_details']['email'] ?? ($obj['customer_email'] ?? '')]
            );

            http_response_code(200);
            respondJson(['success' => true, 'processed' => true, 'result' => $res]);
        } elseif ($eventType === 'payment_intent.succeeded' || $eventType === 'invoice.payment_succeeded') {
            $invoiceNumber = $obj['metadata']['invoice_number'] ?? ($obj['metadata']['invoice_id'] ?? ($obj['client_reference_id'] ?? ($obj['id'] ?? '')));
            if ($invoiceNumber) {
                $rawCents = $obj['amount_received'] ?? ($obj['amount_paid'] ?? ($obj['amount'] ?? 0));
                $res = processSuccessfulPayment(
                    $db,
                    'stripe',
                    $eventId,
                    $eventType,
                    $invoiceNumber,
                    $obj['id'],
                    $obj['payment_intent'] ?? $obj['id'],
                    $rawCents / 100,
                    strtoupper($obj['currency'] ?? 'USD'),
                    ['payment_method' => 'card']
                );
            }
            http_response_code(200);
            respondJson(['success' => true, 'received' => true]);
        } elseif ($eventType === 'charge.refunded') {
            // Handle Stripe Refund event
            $chargeId = $obj['id'] ?? '';
            $paymentIntentId = $obj['payment_intent'] ?? $chargeId;
            $db->prepare("UPDATE payments SET status = 'refunded' WHERE transaction_id IN (?, ?) OR provider_payment_id IN (?, ?)")->execute([$chargeId, $paymentIntentId, $chargeId, $paymentIntentId]);
            http_response_code(200);
            respondJson(['success' => true, 'refund_recorded' => true]);
        } else {
            // Acknowledge other Stripe events
            http_response_code(200);
            respondJson(['success' => true, 'status' => 'ignored']);
        }
        break;

    // ── 4B. Automatic Real-Time Stripe Session & Invoice Verification ──
    case 'stripe/verify':
    case 'stripe-verify':
        $input = json_decode(file_get_contents('php://input'), true) ?: $_POST;
        $invRef = trim((string)($input['invoice'] ?? $input['invoice_number'] ?? $_GET['invoice'] ?? ''));
        $sessionId = trim((string)($input['session_id'] ?? $input['sessionId'] ?? $_GET['session_id'] ?? ''));

        if ($invRef === '' && $sessionId === '') {
            respondJson(['success' => false, 'error' => 'Invoice number or Stripe session_id is required.'], 400);
        }

        $lookup = $invRef !== '' ? $invRef : $sessionId;
        $stmt = $db->prepare("SELECT * FROM invoices WHERE invoice_number = ? OR id = ? OR transaction_id = ? LIMIT 1");
        $stmt->execute([$lookup, $lookup, $sessionId ?: $lookup]);
        $inv = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$inv) {
            respondJson(['success' => false, 'error' => 'Invoice not found.'], 404);
        }

        if ($inv['status'] === 'paid') {
            respondJson([
                'success' => true,
                'paid' => true,
                'status' => 'paid',
                'invoiceNumber' => $inv['invoice_number'],
                'planId' => $inv['plan_id'],
                'message' => 'Stripe payment verified and subscription is active!'
            ]);
        }

        $gw = getPaymentGatewayConfig($db, 'stripe');
        $secretKey = trim($gw['secret_key'] ?? '');
        $targetSession = $sessionId ?: trim((string)($inv['transaction_id'] ?? ''));

        if ($secretKey && strlen($secretKey) >= 15 && strpos($secretKey, 'placeholder') === false && $targetSession !== '') {
            $endpoint = strpos($targetSession, 'pi_') === 0
                ? 'payment_intents/' . urlencode($targetSession)
                : 'checkout/sessions/' . urlencode($targetSession);
            $stripeCheck = callStripeApi($secretKey, $endpoint, 'GET');

            if ($stripeCheck['success'] && !empty($stripeCheck['data'])) {
                $sObj = $stripeCheck['data'];
                $isPaid = ($sObj['payment_status'] ?? '') === 'paid' || ($sObj['status'] ?? '') === 'succeeded' || ($sObj['status'] ?? '') === 'complete';
                if ($isPaid) {
                    $txId = $sObj['payment_intent'] ?? ($sObj['id'] ?? $targetSession);
                    $amt = isset($sObj['amount_total']) ? ($sObj['amount_total'] / 100) : (float)$inv['amount'];
                    $cur = strtoupper($sObj['currency'] ?? ($inv['currency'] ?: 'USD'));
                    $res = processSuccessfulPayment(
                        $db,
                        'stripe',
                        'evt_autoverify_' . ($sObj['id'] ?? $inv['id']),
                        'checkout.session.completed',
                        $inv['invoice_number'],
                        $sObj['id'] ?? $targetSession,
                        $txId,
                        $amt,
                        $cur,
                        ['payment_method' => 'card', 'verified_via' => 'stripe_auto_verify']
                    );
                    respondJson([
                        'success' => true,
                        'paid' => true,
                        'status' => 'paid',
                        'invoiceNumber' => $inv['invoice_number'],
                        'planId' => $inv['plan_id'],
                        'result' => $res,
                        'message' => 'Stripe payment automatically verified and credited!'
                    ]);
                }
            }
        }

        respondJson([
            'success' => true,
            'paid' => false,
            'status' => $inv['status'],
            'invoiceNumber' => $inv['invoice_number'],
            'message' => 'Awaiting Stripe payment completion...'
        ]);
        break;

    // ── 4C. Official Bachs.io Webhook Handler (app.bachs.io) ──
    case 'bachs/webhook':
    case 'bachs-webhook':
        $rawPayload = file_get_contents('php://input');
        $sigHeader = $_SERVER['HTTP_X_BACHS_SIGNATURE_V2']
            ?? $_SERVER['HTTP_X_BACHS_SIGNATURE']
            ?? $_SERVER['HTTP_BACHS_SIGNATURE']
            ?? '';
        $tsHeader = $_SERVER['HTTP_X_BACHS_TIMESTAMP']
            ?? $_SERVER['HTTP_BACHS_TIMESTAMP']
            ?? '';

        $gw = getPaymentGatewayConfig($db, 'bachs');
        if (!$gw || empty(trim((string)($gw['webhook_secret'] ?? '')))) {
            http_response_code(400);
            respondJson(['success' => false, 'error' => 'Bachs.io webhook signing secret is not configured in Admin Control Panel.'], 400);
        }

        // Constant-time HMAC-SHA256 verification on untouched raw request body
        if (!verifyBachsWebhookSignature($rawPayload, $sigHeader, $tsHeader, (string)$gw['webhook_secret'])) {
            http_response_code(400);
            respondJson(['success' => false, 'error' => 'Invalid or forged Bachs.io webhook signature.'], 400);
        }

        $event = json_decode($rawPayload, true);
        if (!is_array($event)) {
            http_response_code(400);
            respondJson(['success' => false, 'error' => 'Invalid JSON webhook payload.'], 400);
        }

        $eventType = strtolower(trim((string)($event['event_type'] ?? $event['event'] ?? $event['type'] ?? '')));
        $eventId = (string)($event['id'] ?? $event['event_id'] ?? ('bachs_evt_' . hash('sha256', $rawPayload)));
        $dataObj = is_array($event['data']['object'] ?? null)
            ? $event['data']['object']
            : (is_array($event['data'] ?? null) ? $event['data'] : $event);
        $meta = is_array($dataObj['metadata'] ?? null) ? $dataObj['metadata'] : [];

        $successEvents = [
            'collection.succeeded',
            'checkout.completed',
            'checkout.session.completed',
            'checkout_session.completed',
            'payment.succeeded',
            'payment.completed',
            'invoice.paid',
            'invoice.payment_succeeded',
            'subscription.created',
            'subscription.activated',
            'subscription.renewed',
            'customer.subscription.created'
        ];
        $refundEvents = ['collection.refunded', 'refund.succeeded', 'charge.refunded', 'payment.refunded'];
        $failedEvents = ['collection.failed', 'payment.failed', 'checkout.expired', 'invoice.payment_failed'];

        if (in_array($eventType, $successEvents, true)) {
            $invoiceObj = is_array($dataObj['invoice'] ?? null) ? $dataObj['invoice'] : [];
            $subObj = is_array($dataObj['subscription'] ?? null) ? $dataObj['subscription'] : [];
            $invoiceRef = (string)(
                $meta['invoice_number']
                ?? $meta['invoice_id']
                ?? ($invoiceObj['reference'] ?? null)
                ?? ($subObj['metadata']['invoice_number'] ?? null)
                ?? $dataObj['reference']
                ?? $dataObj['checkout_session_id']
                ?? $dataObj['session_id']
                ?? $dataObj['id']
                ?? ''
            );
            $providerPayId = (string)($dataObj['payment_id'] ?? $dataObj['collection_id'] ?? $dataObj['id'] ?? $eventId);
            $txId = (string)($dataObj['reference'] ?? $dataObj['transaction_id'] ?? $providerPayId);
            $rawAmt = $dataObj['amount'] ?? ($dataObj['pricing']['amount'] ?? ($dataObj['total_amount'] ?? 0));
            $amount = is_numeric($rawAmt) ? (float)$rawAmt : 0.0;
            $currency = strtoupper((string)($dataObj['currency'] ?? ($dataObj['pricing']['currency'] ?? ($gw['currency'] ?: 'USD'))));
            $payMethod = (string)($dataObj['payment_method'] ?? $dataObj['channel'] ?? 'bachs');

            $res = processSuccessfulPayment(
                $db,
                'bachs',
                $eventId,
                $eventType,
                $invoiceRef,
                $providerPayId,
                $txId,
                $amount,
                $currency,
                [
                    'payment_method' => $payMethod,
                    'customer_email' => $dataObj['customer']['email'] ?? ($dataObj['customer_email'] ?? ''),
                    'bachs_reference' => $dataObj['reference'] ?? '',
                    'paid_at' => $dataObj['paid_at'] ?? $dataObj['completed_at'] ?? $dataObj['succeeded_at'] ?? $event['created_at'] ?? '',
                    'raw_event_type' => $eventType
                ]
            );

            http_response_code(200);
            respondJson(['success' => true, 'processed' => true, 'result' => $res]);
        } elseif (in_array($eventType, $refundEvents, true)) {
            $refId = (string)($dataObj['reference'] ?? $dataObj['payment_id'] ?? $dataObj['id'] ?? '');
            if ($refId !== '') {
                $db->prepare("UPDATE payments SET status = 'refunded' WHERE gateway = 'bachs' AND (transaction_id = ? OR provider_payment_id = ?)")
                   ->execute([$refId, $refId]);
            }
            http_response_code(200);
            respondJson(['success' => true, 'refund_recorded' => true]);
        } elseif (in_array($eventType, $failedEvents, true)) {
            $invoiceRef = (string)($meta['invoice_number'] ?? $meta['invoice_id'] ?? $dataObj['reference'] ?? '');
            try {
                $db->prepare("
                    INSERT IGNORE INTO payment_events (id, provider, event_id, event_type, invoice_id, payload, status, error_message, received_at, processed_at)
                    VALUES (?, 'bachs', ?, ?, ?, ?, 'failed', 'Payment failed or expired at Bachs.io', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                ")->execute(['pevt_' . bin2hex(random_bytes(8)), $eventId, $eventType, $invoiceRef, $rawPayload]);
            } catch (Throwable $e) {}
            http_response_code(200);
            respondJson(['success' => true, 'recorded' => true, 'status' => $eventType]);
        } else {
            http_response_code(200);
            respondJson(['success' => true, 'status' => 'ignored', 'event_type' => $eventType]);
        }
        break;

    // ── 4D. Automatic Real-Time Bachs.io Session & Invoice Verification ──
    case 'bachs/verify':
    case 'bachs-verify':
        $input = json_decode(file_get_contents('php://input'), true) ?: $_POST;
        $invRef = trim((string)($input['invoice'] ?? $input['invoice_number'] ?? $_GET['invoice'] ?? ''));
        $sessionId = trim((string)($input['session_id'] ?? $input['sessionId'] ?? $_GET['session_id'] ?? ''));

        if ($invRef === '' && $sessionId === '') {
            respondJson(['success' => false, 'error' => 'Invoice number or Bachs.io session_id is required.'], 400);
        }

        $lookup = $invRef !== '' ? $invRef : $sessionId;
        $stmt = $db->prepare("SELECT * FROM invoices WHERE invoice_number = ? OR id = ? OR transaction_id = ? LIMIT 1");
        $stmt->execute([$lookup, $lookup, $sessionId ?: $lookup]);
        $inv = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$inv) {
            respondJson(['success' => false, 'error' => 'Invoice not found.'], 404);
        }

        if ($inv['status'] === 'paid') {
            respondJson([
                'success' => true,
                'paid' => true,
                'status' => 'paid',
                'gateway' => 'bachs',
                'invoiceNumber' => $inv['invoice_number'],
                'planId' => $inv['plan_id'],
                'message' => 'Bachs.io payment verified and subscription is active!'
            ]);
        }

        $gw = getPaymentGatewayConfig($db, 'bachs');
        $secretKey = trim($gw['secret_key'] ?? '');
        $bachsCfg = is_array($gw['config'] ?? null) ? $gw['config'] : [];
        $isSandbox = !empty($gw['is_test_mode']);
        $targetSession = $sessionId ?: trim((string)($inv['transaction_id'] ?? ''));

        if ($secretKey && strlen($secretKey) >= 12 && strpos($secretKey, 'placeholder') === false && $targetSession !== '') {
            $checkoutBase = '/' . trim((string)($bachsCfg['checkout_endpoint'] ?? '/v1/checkout-sessions'), '/');
            $bachsCheck = callBachsApi($secretKey, $checkoutBase . '/' . urlencode($targetSession), 'GET', [], $isSandbox, $bachsCfg);

            if ($bachsCheck['success'] && !empty($bachsCheck['data'])) {
                $rawObj = $bachsCheck['data'];
                $sObj = is_array($rawObj['data'] ?? null) ? $rawObj['data'] : $rawObj;
                $stVal = strtolower((string)($sObj['payment_status'] ?? $sObj['status'] ?? ''));
                $isPaid = in_array($stVal, ['paid', 'succeeded', 'completed', 'complete', 'settled'], true);

                if ($isPaid) {
                    $txId = (string)($sObj['reference'] ?? $sObj['payment_id'] ?? $sObj['id'] ?? $targetSession);
                    $rawAmt = $sObj['amount'] ?? ($sObj['pricing']['amount'] ?? $inv['amount']);
                    $amt = is_numeric($rawAmt) ? (float)$rawAmt : (float)$inv['amount'];
                    $cur = strtoupper((string)($sObj['currency'] ?? ($sObj['pricing']['currency'] ?? ($inv['currency'] ?: 'USD'))));

                    $res = processSuccessfulPayment(
                        $db,
                        'bachs',
                        'bachs_autoverify_' . ($sObj['id'] ?? $inv['id']),
                        'collection.succeeded',
                        $inv['invoice_number'],
                        (string)($sObj['id'] ?? $targetSession),
                        $txId,
                        $amt,
                        $cur,
                        [
                            'payment_method' => $sObj['payment_method'] ?? 'bachs',
                            'paid_at' => $sObj['paid_at'] ?? $sObj['completed_at'] ?? $sObj['succeeded_at'] ?? $sObj['updated_at'] ?? '',
                            'verified_via' => 'bachs_auto_verify'
                        ]
                    );
                    respondJson([
                        'success' => true,
                        'paid' => true,
                        'status' => 'paid',
                        'gateway' => 'bachs',
                        'invoiceNumber' => $inv['invoice_number'],
                        'planId' => $inv['plan_id'],
                        'result' => $res,
                        'message' => 'Bachs.io payment verified and subscription activated!'
                    ]);
                }
            }
        }

        respondJson([
            'success' => true,
            'paid' => false,
            'status' => $inv['status'],
            'gateway' => 'bachs',
            'invoiceNumber' => $inv['invoice_number'],
            'message' => 'Awaiting Bachs.io payment confirmation...'
        ]);
        break;

    // ── 5. Official Cryptocurrency IPN / Webhook Handler ──
    case 'crypto/webhook':
    case 'crypto-webhook':
        $rawPayload = file_get_contents('php://input');
        $gw = getPaymentGatewayConfig($db, 'crypto');
        $event = json_decode($rawPayload, true) ?: $_POST;

        $paymentStatus = strtolower($event['payment_status'] ?? $event['status'] ?? '');
        $orderId = $event['order_id'] ?? $event['invoice_id'] ?? '';
        $paymentId = (string)($event['payment_id'] ?? $event['id'] ?? bin2hex(random_bytes(8)));
        $amount = (float)($event['price_amount'] ?? $event['pay_amount'] ?? 0);
        $currency = strtoupper($event['price_currency'] ?? 'USD');

        // Check if payment is confirmed
        if (in_array($paymentStatus, ['finished', 'confirmed', 'paid', 'completed'])) {
            $res = processSuccessfulPayment(
                $db,
                'crypto',
                'crypto_' . $paymentId,
                'crypto.payment.confirmed',
                $orderId,
                $paymentId,
                $event['pay_address'] ?? $paymentId,
                $amount,
                $currency,
                $event
            );
            respondJson(['success' => true, 'result' => $res]);
        } else {
            respondJson(['success' => true, 'status' => 'pending_confirmation']);
        }
        break;

    // ── 6. List Supported In-House Direct-to-TrustWallet Networks ──
    case 'crypto/networks':
    case 'crypto-networks':
        $gw = getPaymentGatewayConfig($db, 'crypto');
        $gwCfg = is_array($gw['config'] ?? null) ? $gw['config'] : [];
        $networks = InHouseCryptoGateway::getNetworks($gwCfg);
        $list = [];
        foreach ($networks as $id => $net) {
            $hdEnabled = HdWalletSweepService::isHdModeEnabled($gwCfg, $net);
            $list[] = [
                'id' => $net['id'],
                'symbol' => $net['symbol'],
                'network' => $net['network'],
                'label' => $net['label'],
                'standard' => $net['standard'],
                'confirmations' => (int)$net['confirmations'],
                'hdMode' => $hdEnabled,
                'configured' => (trim((string)$net['wallet']) !== '' || $hdEnabled)
            ];
        }
        respondJson(['success' => true, 'provider' => 'inhouse_trustwallet', 'networks' => $list]);
        break;

    // ── 6B. Live Crypto USD Exchange Rate ──
    case 'crypto/rate':
    case 'crypto-rate':
        $sym = strtoupper(trim((string)($_GET['symbol'] ?? $_POST['symbol'] ?? 'USDT')));
        $rateUsd = InHouseCryptoGateway::getUsdPrice($sym);
        respondJson([
            'success' => true,
            'symbol' => $sym,
            'rateUsd' => $rateUsd,
            'source' => ($sym === 'USDT' || $sym === 'USDC') ? 'peg-1.0' : 'binance-live'
        ]);
        break;

    // ── 6C. Complete Desktop/Web Billing Summary (Wallet + Current Plan + Plans + Gateways + Crypto Networks + Invoices) ──
    case 'billing-summary':
        $user = getAuthenticatedUser();
        if (!$user) {
            respondJson(['success' => false, 'error' => 'Authentication required.'], 401);
        }
        ensureUserWalletSchema($db);

        // 1. User USD Wallet Balance
        $wStmt = $db->prepare("SELECT balance_usd FROM user_wallets WHERE user_id = ?");
        $wStmt->execute([$user['id']]);
        $walletBalanceUsd = round((float)($wStmt->fetchColumn() ?: 0), 2);

        $proxyWalletBalanceUsd = 0.0;
        try {
            $pwStmt = $db->prepare("SELECT balance_usd FROM proxy_store_wallets WHERE user_id = ?");
            $pwStmt->execute([$user['id']]);
            $proxyWalletBalanceUsd = round((float)($pwStmt->fetchColumn() ?: 0), 2);
        } catch (Throwable $e) {}

        // 2. Current Subscription
        $subStmt = $db->prepare("
            SELECT s.*, pl.name AS plan_name, pl.description AS plan_description,
                   pl.monthly_price, pl.yearly_price, pl.profile_limit, pl.team_limit, pl.api_limit
            FROM subscriptions s
            LEFT JOIN pricing_plans pl ON pl.id = s.plan_id
            WHERE s.user_id = ?
            LIMIT 1
        ");
        $subStmt->execute([$user['id']]);
        $subRow = $subStmt->fetch(PDO::FETCH_ASSOC) ?: null;
        $subscriptionOut = null;
        if ($subRow) {
            $expTs = !empty($subRow['expires_at']) ? strtotime($subRow['expires_at']) : 0;
            $daysRem = $expTs > 0 ? (int)ceil(($expTs - time()) / 86400) : 0;
            $isExpired = ($expTs > 0 && $expTs < time()) || strtolower((string)$subRow['status']) === 'expired';
            $subscriptionOut = [
                'id' => $subRow['id'],
                'plan_id' => $subRow['plan_id'],
                'plan_name' => $subRow['plan_name'] ?: ucfirst(str_replace('plan_', '', (string)$subRow['plan_id'])),
                'plan_description' => $subRow['plan_description'] ?? '',
                'status' => $isExpired ? 'expired' : ($subRow['status'] ?: 'active'),
                'starts_at' => $subRow['starts_at'] ?? null,
                'expires_at' => $subRow['expires_at'] ?? null,
                'days_remaining' => max(0, $daysRem),
                'is_expired' => $isExpired,
                'profile_limit' => (int)($subRow['profile_limit'] ?? 3),
                'team_limit' => (int)($subRow['team_limit'] ?? 1),
                'device_limit' => (int)($subRow['device_limit'] ?? ($subRow['team_limit'] ?? 1)),
                'api_limit' => (string)($subRow['api_limit'] ?? 'Basic'),
                'monthly_price' => (float)($subRow['monthly_price'] ?? 0),
                'yearly_price' => (float)($subRow['yearly_price'] ?? 0)
            ];
        }

        // 3. All Active Pricing Plans
        $plansRows = $db->query("SELECT * FROM pricing_plans WHERE is_active = 1 OR is_active IS NULL ORDER BY sort_order ASC, monthly_price ASC")->fetchAll(PDO::FETCH_ASSOC);
        $plansOut = [];
        foreach ($plansRows as $pl) {
            $calcY = computePlanBillingAmount($pl, 'yearly');
            $plansOut[] = [
                'id' => $pl['id'],
                'name' => $pl['name'],
                'slug' => $pl['slug'] ?? $pl['id'],
                'description' => $pl['description'] ?? '',
                'monthly_price' => (float)$pl['monthly_price'],
                'yearly_monthly_equivalent' => (float)$pl['yearly_price'],
                'yearly_total_price' => (float)$calcY['amount'],
                'profile_limit' => (int)$pl['profile_limit'],
                'team_limit' => (int)$pl['team_limit'],
                'api_limit' => (string)($pl['api_limit'] ?? 'Basic'),
                'badge' => (string)($pl['badge'] ?? ''),
                'is_popular' => !empty($pl['is_popular'])
            ];
        }

        // 4. Enabled Gateways
        $gwRows = $db->query("SELECT gateway_key, name, is_enabled, is_test_mode, currency, config_json FROM payment_gateways ORDER BY id ASC")->fetchAll(PDO::FETCH_ASSOC);
        $gatewaysOut = [];
        $cryptoCfg = [];
        foreach ($gwRows as $g) {
            $gConf = json_decode($g['config_json'] ?? '{}', true) ?: [];
            if ($g['gateway_key'] === 'crypto') $cryptoCfg = $gConf;
            $gatewaysOut[] = [
                'gateway_key' => $g['gateway_key'],
                'name' => $g['name'] ?: ucfirst($g['gateway_key']),
                'is_enabled' => (bool)$g['is_enabled'],
                'is_test_mode' => (bool)$g['is_test_mode'],
                'currency' => strtoupper($g['currency'] ?: 'USD')
            ];
        }

        // 5. Crypto Networks (including HD Sweep Mode status)
        $rawNets = InHouseCryptoGateway::getNetworks($cryptoCfg);
        $cryptoNetworksOut = [];
        foreach ($rawNets as $net) {
            $hdEnabled = HdWalletSweepService::isHdModeEnabled($cryptoCfg, $net);
            $cryptoNetworksOut[] = [
                'id' => $net['id'],
                'symbol' => $net['symbol'],
                'network' => $net['network'],
                'label' => $net['label'],
                'standard' => $net['standard'],
                'confirmations' => (int)$net['confirmations'],
                'hdMode' => $hdEnabled,
                'configured' => (trim((string)$net['wallet']) !== '' || $hdEnabled)
            ];
        }

        // 6. Recent User Invoices (including crypto metadata for pending deposit resume)
        $invStmt = $db->prepare("
            SELECT i.*, pl.name AS plan_name
            FROM invoices i
            LEFT JOIN pricing_plans pl ON pl.id = i.plan_id
            WHERE i.user_id = ?
            ORDER BY i.created_at DESC
            LIMIT 30
        ");
        $invStmt->execute([$user['id']]);
        $invRows = $invStmt->fetchAll(PDO::FETCH_ASSOC);
        $invoicesOut = [];
        foreach ($invRows as $ir) {
            $m = json_decode((string)($ir['metadata'] ?? ''), true);
            if (!is_array($m)) $m = [];
            $cm = is_array($m['inhouse_crypto'] ?? null) ? $m['inhouse_crypto'] : null;
            $invoicesOut[] = [
                'id' => $ir['id'],
                'invoiceNumber' => $ir['invoice_number'],
                'planId' => $ir['plan_id'],
                'planName' => $ir['plan_name'] ?: ($m['plan_name'] ?? ($ir['plan_id'] === 'wallet_deposit' ? 'Wallet Deposit' : ucfirst(str_replace('plan_', '', (string)$ir['plan_id'])))),
                'amountUsd' => (float)$ir['amount'],
                'currency' => strtoupper($ir['currency'] ?: 'USD'),
                'gateway' => strtolower($ir['gateway'] ?: 'crypto'),
                'status' => strtolower($ir['status'] ?: 'pending'),
                'transactionId' => $ir['transaction_id'] ?? null,
                'createdAt' => $ir['created_at'],
                'paidAt' => $ir['paid_at'] ?? null,
                'expiresAt' => $ir['expires_at'] ?? ($cm['expiresAt'] ?? null),
                'crypto' => $cm ? [
                    'mode' => $cm['mode'] ?? 'direct',
                    'networkId' => $cm['networkId'] ?? '',
                    'network' => $cm['network'] ?? '',
                    'networkLabel' => $cm['label'] ?? '',
                    'symbol' => $cm['symbol'] ?? '',
                    'standard' => $cm['standard'] ?? '',
                    'payAddress' => $cm['depositAddress'] ?? ($cm['wallet'] ?? ''),
                    'payAmount' => $cm['expectedCryptoAmount'] ?? '',
                    'rateUsd' => (float)($cm['rateUsd'] ?? 1),
                    'requiredConfirmations' => (int)($cm['confirmationsRequired'] ?? 12),
                    'derivationPath' => $cm['derivationPath'] ?? null,
                    'txHash' => $cm['txHash'] ?? null,
                    'sweepStatus' => $cm['sweepStatus'] ?? null
                ] : null
            ];
        }

        // 7. Recent Wallet Ledger
        $ledgerRows = [];
        try {
            $lStmt = $db->prepare("SELECT * FROM user_wallet_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT 20");
            $lStmt->execute([$user['id']]);
            $ledgerRows = $lStmt->fetchAll(PDO::FETCH_ASSOC);
        } catch (Throwable $e) {}

        respondJson([
            'success' => true,
            'walletBalanceUsd' => $walletBalanceUsd,
            'proxyWalletBalanceUsd' => $proxyWalletBalanceUsd,
            'subscription' => $subscriptionOut,
            'plans' => $plansOut,
            'gateways' => $gatewaysOut,
            'cryptoNetworks' => $cryptoNetworksOut,
            'invoices' => $invoicesOut,
            'walletLedger' => $ledgerRows
        ]);
        break;

    // ── 6D. Instant Subscription Upgrade / Renew Using Account USD Wallet Balance ──
    case 'pay-with-wallet':
        $user = getAuthenticatedUser();
        if (!$user) {
            respondJson(['success' => false, 'error' => 'Authentication required.'], 401);
        }
        ensureUserWalletSchema($db);

        $input = json_decode(file_get_contents('php://input'), true) ?: $_POST;
        $planId = trim((string)($input['plan_id'] ?? $input['planId'] ?? ''));
        $billingCycle = strtolower(trim((string)($input['billing_cycle'] ?? $input['billingCycle'] ?? 'monthly')));
        if ($planId === '') {
            respondJson(['success' => false, 'error' => 'Plan ID is required.'], 400);
        }

        $planStmt = $db->prepare("SELECT * FROM pricing_plans WHERE id = ?");
        $planStmt->execute([$planId]);
        $plan = $planStmt->fetch(PDO::FETCH_ASSOC);
        if (!$plan) {
            respondJson(['success' => false, 'error' => 'Selected pricing plan not found.'], 404);
        }

        $calc = computePlanBillingAmount($plan, $billingCycle);
        $chargeUsd = round((float)$calc['amount'], 2);
        $durationDays = (int)$calc['duration_days'];
        if ($chargeUsd <= 0) {
            respondJson(['success' => false, 'error' => 'Free plan does not require wallet payment.'], 400);
        }

        $invId = 'inv_' . bin2hex(random_bytes(8));
        $invNumber = 'INV-WAL-' . date('Y') . '-' . strtoupper(bin2hex(random_bytes(3)));
        $newBalanceUsd = 0.0;

        try {
            $db->beginTransaction();

            $db->prepare("INSERT IGNORE INTO `user_wallets` (`user_id`, `balance_usd`) VALUES (?, 0.00)")->execute([$user['id']]);
            $balStmt = $db->prepare("SELECT balance_usd FROM user_wallets WHERE user_id = ? FOR UPDATE");
            $balStmt->execute([$user['id']]);
            $currentBal = round((float)($balStmt->fetchColumn() ?: 0), 2);

            if ($currentBal < $chargeUsd) {
                $db->rollBack();
                respondJson([
                    'success' => false,
                    'error' => 'Insufficient wallet balance. Plan requires $' . number_format($chargeUsd, 2) . ' USD, your balance is $' . number_format($currentBal, 2) . ' USD. Please deposit funds first.'
                ], 400);
            }

            $newBalanceUsd = round($currentBal - $chargeUsd, 2);
            $db->prepare("UPDATE user_wallets SET balance_usd = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?")->execute([$newBalanceUsd, $user['id']]);

            $db->prepare("
                INSERT INTO user_wallet_ledger (id, user_id, type, amount_usd, description, reference_id, created_at)
                VALUES (?, ?, 'subscription_payment', ?, ?, ?, CURRENT_TIMESTAMP)
            ")->execute([
                'uwl_' . bin2hex(random_bytes(8)),
                $user['id'],
                -$chargeUsd,
                'Subscription: ' . $plan['name'] . ' (' . ucfirst($calc['cycle']) . ')',
                $invNumber
            ]);

            $invMeta = [
                'billing_cycle' => $calc['cycle'],
                'duration_days' => $durationDays,
                'plan_name' => $plan['name'],
                'payment_method' => 'usd_wallet'
            ];
            $db->prepare("
                INSERT INTO invoices (id, invoice_number, user_id, plan_id, amount, amount_cents, currency, status, gateway, metadata, created_at, expires_at)
                VALUES (?, ?, ?, ?, ?, ?, 'USD', 'pending', 'wallet', ?, CURRENT_TIMESTAMP, DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 1 HOUR))
            ")->execute([$invId, $invNumber, $user['id'], $planId, $chargeUsd, (int)round($chargeUsd * 100), json_encode($invMeta)]);

            $db->commit();
        } catch (Throwable $txErr) {
            if ($db->inTransaction()) $db->rollBack();
            respondJson(['success' => false, 'error' => 'Wallet deduction failed: ' . $txErr->getMessage()], 500);
        }

        // Activate / Renew Subscription atomically via canonical payment processor
        $actRes = processSuccessfulPayment(
            $db,
            'wallet',
            'wal_evt_' . $invId,
            'wallet.subscription.paid',
            $invNumber,
            $invId,
            $invNumber,
            $chargeUsd,
            'USD',
            ['payment_method' => 'usd_wallet', 'billing_cycle' => $calc['cycle'], 'duration_days' => $durationDays]
        );

        respondJson([
            'success' => true,
            'invoiceNumber' => $invNumber,
            'planId' => $planId,
            'planName' => $plan['name'],
            'billingCycle' => $calc['cycle'],
            'amountCharged' => $chargeUsd,
            'newBalanceUsd' => $newBalanceUsd,
            'expiresAt' => $actRes['expiresAt'] ?? ($actRes['expires_at'] ?? null),
            'message' => "Successfully activated {$plan['name']} ({$calc['cycle']}) using your USD Wallet!"
        ]);
        break;

    // ── 7. Verify & Auto-Confirm In-House Crypto Payment (Activates Package Immediately) ──
    case 'crypto/verify':
    case 'crypto-verify':
        $input = json_decode(file_get_contents('php://input'), true) ?: $_POST;
        $invRef = trim((string)($input['invoice'] ?? $input['invoice_number'] ?? $input['invoiceNumber'] ?? $_GET['invoice'] ?? ''));
        $txHash = trim((string)($input['tx_hash'] ?? $input['txHash'] ?? $_GET['tx_hash'] ?? ''));

        if ($invRef === '') {
            respondJson(['success' => false, 'error' => 'Invoice number is required.'], 400);
        }

        $stmt = $db->prepare("SELECT * FROM invoices WHERE invoice_number = ? OR id = ? LIMIT 1");
        $stmt->execute([$invRef, $invRef]);
        $inv = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$inv) {
            respondJson(['success' => false, 'error' => 'Invoice not found.'], 404);
        }

        $result = verifyAndActivateInHouseCryptoInvoice($db, $inv, $txHash);
        respondJson($result, !empty($result['success']) ? 200 : 400);
        break;

    // ── 8. Admin: Inspect HD Deposit Addresses & Auto-Sweep Status ──
    case 'my-invoices':
    case 'user-invoices':
        $user = getAuthenticatedUser();
        if (!$user) {
            respondJson(['success' => false, 'error' => 'Authentication required.'], 401);
        }

        // Fetch user's active subscription summary
        $subStmt = $db->prepare("
            SELECT s.*, pl.name AS plan_name, pl.profile_limit, pl.team_limit, pl.api_limit
            FROM subscriptions s
            LEFT JOIN pricing_plans pl ON pl.id = s.plan_id
            WHERE s.user_id = ?
            LIMIT 1
        ");
        $subStmt->execute([$user['id']]);
        $activeSub = $subStmt->fetch(PDO::FETCH_ASSOC) ?: null;

        // Fetch user's invoices joined with payments & plan specs
        $invStmt = $db->prepare("
            SELECT i.id AS invoice_id,
                   i.invoice_number,
                   i.plan_id,
                   i.amount,
                   i.currency,
                   i.gateway,
                   i.status AS invoice_status,
                   i.transaction_id AS invoice_tx_id,
                   i.metadata AS invoice_metadata,
                   i.paid_at AS invoice_paid_at,
                   i.created_at AS invoice_created_at,
                   p.id AS payment_id,
                   p.transaction_id AS payment_tx_id,
                   p.provider_payment_id,
                   p.payment_method,
                   p.status AS payment_status,
                   p.paid_at AS payment_paid_at,
                   p.metadata AS payment_metadata,
                   pl.name AS plan_name,
                   pl.profile_limit,
                   pl.team_limit,
                   pl.api_limit
            FROM invoices i
            LEFT JOIN payments p ON p.invoice_id = i.id
            LEFT JOIN pricing_plans pl ON pl.id = i.plan_id
            WHERE i.user_id = ?
            ORDER BY COALESCE(p.paid_at, i.paid_at, i.created_at) DESC
            LIMIT 50
        ");
        $invStmt->execute([$user['id']]);
        $rows = $invStmt->fetchAll(PDO::FETCH_ASSOC);

        $items = [];
        foreach ($rows as $r) {
            $invMeta = json_decode((string)($r['invoice_metadata'] ?? ''), true);
            $payMeta = json_decode((string)($r['payment_metadata'] ?? ''), true);
            if (!is_array($invMeta)) $invMeta = [];
            if (!is_array($payMeta)) $payMeta = [];

            $status = strtolower((string)($r['payment_status'] ?: $r['invoice_status'] ?: 'pending'));
            $isPaid = ($status === 'paid');
            $planName = $r['plan_name'] ?: ucfirst(str_replace('plan_', '', (string)($r['plan_id'] ?? 'Subscription')));
            $profiles = (int)($r['profile_limit'] ?? ($activeSub['profile_limit'] ?? 50));
            $devices = (int)($r['team_limit'] ?? ($activeSub['team_limit'] ?? 3));
            $apiLimit = (string)($r['api_limit'] ?: ($activeSub['api_limit'] ?? 'Full API Access'));
            $txId = (string)($r['payment_tx_id'] ?: $r['provider_payment_id'] ?: $r['invoice_tx_id'] ?: '');
            $paidAt = (string)($r['payment_paid_at'] ?: $r['invoice_paid_at'] ?: '');
            $receiptNo = (string)($payMeta['receipt_number'] ?? ($invMeta['bachs']['receipt_number'] ?? ''));
            $cardInfo = (string)($payMeta['payment_method'] ?? $r['payment_method'] ?? ($invMeta['bachs']['card'] ?? 'Card'));
            $desc = (string)(
                $payMeta['description']
                ?? ($invMeta['subscription']['description'] ?? '')
                ?: "AntiProfiles {$planName} Plan — Monthly Digital Subscription ({$profiles} Isolated Browser Profiles, {$devices} Devices, {$apiLimit})"
            );

            $startsAt = $isPaid ? ($activeSub['starts_at'] ?? $paidAt ?: $r['invoice_created_at']) : null;
            $expiresAt = $isPaid ? ($activeSub['expires_at'] ?? ($paidAt ? date('Y-m-d H:i:s', strtotime($paidAt . ' +30 days')) : null)) : null;

            $items[] = [
                'invoice_id' => $r['invoice_id'],
                'invoice_number' => $r['invoice_number'],
                'payment_id' => $r['payment_id'],
                'transaction_id' => $txId,
                'provider_payment_id' => (string)($r['provider_payment_id'] ?? ''),
                'receipt_number' => $receiptNo,
                'plan_id' => $r['plan_id'],
                'plan_name' => $planName,
                'profile_limit' => $profiles,
                'device_limit' => $devices,
                'api_limit' => $apiLimit,
                'description' => $desc,
                'amount' => (float)$r['amount'],
                'currency' => strtoupper((string)($r['currency'] ?: 'USD')),
                'gateway' => strtolower((string)($r['gateway'] ?: 'card')),
                'payment_method' => $cardInfo,
                'status' => $status,
                'paid_at' => $paidAt,
                'created_at' => $r['invoice_created_at'],
                'delivery' => [
                    'delivered' => $isPaid,
                    'status_label' => $isPaid ? 'Delivered & Activated' : ($status === 'refunded' ? 'Refunded' : 'Awaiting Payment'),
                    'method' => 'Instant Digital License Provisioning (Cloud Account & Desktop App)',
                    'delivered_at' => $isPaid ? ($paidAt ?: $r['invoice_created_at']) : null,
                    'service_starts_at' => $startsAt,
                    'service_expires_at' => $expiresAt,
                    'grace_period_days' => (int)($activeSub['grace_period_days'] ?? 3),
                    'recipient_name' => $user['name'] ?? 'Customer',
                    'recipient_email' => $user['email'] ?? ''
                ]
            ];
        }

        respondJson([
            'success' => true,
            'subscription' => $activeSub,
            'data' => $items
        ]);
        break;

    case 'crypto/sweep-status':
    case 'crypto-sweep-status':
        $user = getAuthenticatedUser();
        if (!$user || !in_array(strtolower((string)($user['role'] ?? '')), ['admin', 'super_admin'], true)) {
            respondJson(['success' => false, 'error' => 'Admin access required.'], 403);
        }
        HdWalletSweepService::ensureSchema($db);
        $rows = $db->query("
            SELECT id, invoice_number, network, symbol, derivation_index, deposit_address,
                   treasury_wallet, expected_amount, received_amount, status,
                   deposit_tx_hash, sweep_tx_hash, sweep_amount, sweep_error, sweep_attempts,
                   created_at, confirmed_at, swept_at
            FROM crypto_hd_deposits
            ORDER BY created_at DESC
            LIMIT 50
        ")->fetchAll(PDO::FETCH_ASSOC);
        respondJson(['success' => true, 'deposits' => $rows]);
        break;

    default:
        respondJson(['success' => false, 'error' => "Unknown payment action: '{$action}'."], 404);
        break;
}
} catch (Throwable $e) {
    error_log('[AntiProfiles Payments API Error] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    respondJson([
        'success' => false,
        'error' => 'Payment processing error: ' . $e->getMessage()
    ], 400);
}
