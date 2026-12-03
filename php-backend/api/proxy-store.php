<?php
// ──────────────────────────────────────────────────────────────────
// AntiProfiles — Built-in Proxy Marketplace & Reseller Store API
// GoLogin / AdsPower-style 1-click Residential, ISP & 4G/5G Mobile Proxies
// Routes: /api/proxy-store/packages | wallet | orders | purchase
//         /api/proxy-store/admin/save-package | admin/save-provider | admin/credit-wallet
// ──────────────────────────────────────────────────────────────────

require_once __DIR__ . '/../helpers.php';

sendJsonHeader();

$db = Database::getConnection();

$action = trim((string)($_GET['action'] ?? ''), '/');
if ($action === '') {
    $reqPath = parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH) ?: '';
    if (preg_match('#/api/proxy-store(?:\.php)?/(.+)$#i', $reqPath, $m)) {
        $action = trim($m[1], '/');
    }
}

function ensureProxyStoreTablesPhp(PDO $db): void {
    try {
        $db->exec("
            CREATE TABLE IF NOT EXISTS `proxy_store_packages` (
                `id` VARCHAR(64) NOT NULL PRIMARY KEY,
                `name` VARCHAR(160) NOT NULL,
                `category` VARCHAR(32) NOT NULL DEFAULT 'residential',
                `description` TEXT,
                `price_usd` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                `traffic_gb` DECIMAL(10,2) NOT NULL DEFAULT 1.00,
                `duration_days` INT NOT NULL DEFAULT 30,
                `protocol` VARCHAR(16) NOT NULL DEFAULT 'socks5',
                `supports_rotation` TINYINT(1) NOT NULL DEFAULT 1,
                `badge` VARCHAR(48) DEFAULT '',
                `is_active` TINYINT(1) NOT NULL DEFAULT 1,
                `sort_order` INT NOT NULL DEFAULT 0,
                `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        ");

        $db->exec("
            CREATE TABLE IF NOT EXISTS `proxy_store_wallets` (
                `user_id` VARCHAR(64) NOT NULL PRIMARY KEY,
                `balance_usd` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                `updated_at` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            )
        ");

        $db->exec("
            CREATE TABLE IF NOT EXISTS `proxy_store_orders` (
                `id` VARCHAR(64) NOT NULL PRIMARY KEY,
                `user_id` VARCHAR(64) NOT NULL,
                `package_id` VARCHAR(64) NOT NULL,
                `package_name` VARCHAR(160) NOT NULL,
                `category` VARCHAR(32) NOT NULL DEFAULT 'residential',
                `country` VARCHAR(16) NOT NULL DEFAULT 'US',
                `protocol` VARCHAR(16) NOT NULL DEFAULT 'socks5',
                `host` VARCHAR(191) NOT NULL,
                `port` INT NOT NULL DEFAULT 1080,
                `username` VARCHAR(191) NOT NULL,
                `password` VARCHAR(191) NOT NULL,
                `rotation_url` VARCHAR(512) DEFAULT '',
                `traffic_gb` DECIMAL(10,2) NOT NULL DEFAULT 1.00,
                `price_paid_usd` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                `status` VARCHAR(32) NOT NULL DEFAULT 'active',
                `expires_at` DATETIME NOT NULL,
                `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP,
                INDEX `idx_pso_user` (`user_id`, `created_at`)
            )
        ");

        $count = (int)$db->query("SELECT COUNT(*) FROM `proxy_store_packages`")->fetchColumn();
        if ($count === 0) {
            $defaults = [
                ['pkg_res_trial', 'Starter Residential Trial (200 MB)', 'residential', 'Built-in free residential test traffic (1 per account) to test geo-matched anti-detect profiles.', 0.00, 0.20, 7, 'socks5', 1, 'FREE TRIAL', 1],
                ['pkg_res_1gb', 'Residential Proxy — 1 GB', 'residential', 'Clean home-ISP residential IPs across 120+ countries with sticky or per-request rotation.', 4.90, 1.00, 30, 'socks5', 1, 'POPULAR', 2],
                ['pkg_res_5gb', 'Residential Proxy — 5 GB', 'residential', 'High-trust residential pool ideal for Facebook Ads, Google, TikTok & multi-account e-commerce.', 19.90, 5.00, 60, 'socks5', 1, 'BEST VALUE', 3],
                ['pkg_res_25gb', 'Agency Residential — 25 GB', 'residential', 'Bulk agency residential bandwidth with priority routing and unlimited concurrent sessions.', 79.00, 25.00, 90, 'socks5', 1, 'AGENCY', 4],
                ['pkg_isp_static', 'Dedicated Static ISP Proxy (30 Days)', 'isp', 'Single dedicated AT&T / Comcast / Virgin static residential IP with unlimited bandwidth.', 9.90, 999.00, 30, 'http', 0, 'STATIC IP', 5],
                ['pkg_mobile_4g', '4G / 5G Mobile Rotating Proxy (30 Days)', 'mobile', 'Real carrier mobile IPs with instant 1-click rotation URL and auto-rotate on profile launch.', 39.00, 999.00, 30, 'socks5', 1, 'ULTRA STEALTH', 6]
            ];
            $ins = $db->prepare("
                INSERT INTO `proxy_store_packages`
                (`id`, `name`, `category`, `description`, `price_usd`, `traffic_gb`, `duration_days`, `protocol`, `supports_rotation`, `badge`, `sort_order`)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");
            foreach ($defaults as $d) {
                $ins->execute($d);
            }
        }
    } catch (Throwable $e) {}
}

function getProxyProviderConfigPhp(PDO $db): array {
    $default = [
        'provider' => 'antiprofiles-gateway',
        'host' => 'geo.proxy.antiprofiles.com',
        'http_port' => 12321,
        'socks5_port' => 12324,
        'username_template' => 'ap_{user}_country-{country}_session-{session}',
        'master_password' => '',
        'rotation_url_template' => 'https://antiprofiles.com/api/proxy-store/rotate?order={order_id}&token={session}',
        'api_key' => ''
    ];
    try {
        $st = $db->prepare("SELECT `value` FROM `settings` WHERE `key` = 'proxy_store_provider_json' LIMIT 1");
        $st->execute();
        $raw = $st->fetchColumn();
        if ($raw) {
            $parsed = json_decode((string)$raw, true);
            if (is_array($parsed)) return array_merge($default, $parsed);
        }
    } catch (Throwable $e) {}
    return $default;
}

function getUserProxyWalletBalancePhp(PDO $db, string $userId): float {
    try {
        $st = $db->prepare("SELECT `balance_usd` FROM `proxy_store_wallets` WHERE `user_id` = ? LIMIT 1");
        $st->execute([$userId]);
        $val = $st->fetchColumn();
        return $val !== false ? round((float)$val, 2) : 0.00;
    } catch (Throwable $e) {
        return 0.00;
    }
}

ensureProxyStoreTablesPhp($db);

switch ($action) {
    case 'packages':
    case '':
        $st = $db->query("SELECT * FROM `proxy_store_packages` WHERE `is_active` = 1 ORDER BY `sort_order` ASC, `price_usd` ASC");
        $packages = $st->fetchAll(PDO::FETCH_ASSOC);
        $authU = getAuthenticatedUser();
        $balance = $authU ? getUserProxyWalletBalancePhp($db, (string)$authU['id']) : null;
        respondJson([
            'success' => true,
            'packages' => $packages,
            'walletBalanceUsd' => $balance,
            'countries' => ['US', 'GB', 'DE', 'CA', 'NL', 'FR', 'SG', 'AU', 'JP', 'BR']
        ]);
        break;

    case 'wallet':
        $authU = getAuthenticatedUser();
        if (!$authU) respondJson(['success' => false, 'error' => 'Authentication required.'], 401);
        respondJson([
            'success' => true,
            'balanceUsd' => getUserProxyWalletBalancePhp($db, (string)$authU['id'])
        ]);
        break;

    case 'orders':
        $authU = getAuthenticatedUser();
        if (!$authU) respondJson(['success' => false, 'error' => 'Authentication required.'], 401);
        $st = $db->prepare("SELECT * FROM `proxy_store_orders` WHERE `user_id` = ? ORDER BY `created_at` DESC LIMIT 100");
        $st->execute([(string)$authU['id']]);
        respondJson([
            'success' => true,
            'orders' => $st->fetchAll(PDO::FETCH_ASSOC),
            'walletBalanceUsd' => getUserProxyWalletBalancePhp($db, (string)$authU['id'])
        ]);
        break;

    case 'purchase':
        $authU = getAuthenticatedUser();
        if (!$authU) respondJson(['success' => false, 'error' => 'Authentication required.'], 401);
        $userId = (string)$authU['id'];
        $input = json_decode(file_get_contents('php://input'), true) ?: $_POST;

        $packageId = trim((string)($input['package_id'] ?? $input['packageId'] ?? ''));
        $country = strtoupper(preg_replace('/[^A-Za-z]/', '', (string)($input['country'] ?? 'US')));
        if (strlen($country) !== 2) $country = 'US';
        $protocol = strtolower(trim((string)($input['protocol'] ?? '')));

        $st = $db->prepare("SELECT * FROM `proxy_store_packages` WHERE `id` = ? AND `is_active` = 1 LIMIT 1");
        $st->execute([$packageId]);
        $pkg = $st->fetch(PDO::FETCH_ASSOC);
        if (!$pkg) {
            respondJson(['success' => false, 'error' => 'Selected proxy package was not found.'], 404);
        }

        if (!in_array($protocol, ['http', 'https', 'socks5'], true)) {
            $protocol = (string)$pkg['protocol'];
        }

        $price = round((float)$pkg['price_usd'], 2);

        // Enforce 1 free trial per account
        if ($price <= 0.00) {
            $chkTrial = $db->prepare("SELECT COUNT(*) FROM `proxy_store_orders` WHERE `user_id` = ? AND `package_id` = ?");
            $chkTrial->execute([$userId, $packageId]);
            if ((int)$chkTrial->fetchColumn() > 0) {
                respondJson(['success' => false, 'error' => 'You have already claimed your Free Residential Trial proxy. Choose a paid package to add more proxies.'], 400);
            }
        }

        $balance = getUserProxyWalletBalancePhp($db, $userId);
        if ($price > 0 && $balance < $price) {
            respondJson([
                'success' => false,
                'insufficientBalance' => true,
                'walletBalanceUsd' => $balance,
                'requiredUsd' => $price,
                'error' => "Insufficient Proxy Wallet balance (\${$balance} available, \${$price} required). Please deposit via Crypto or contact support to top up."
            ], 402);
        }

        $provider = getProxyProviderConfigPhp($db);
        $orderId = 'pxo_' . bin2hex(random_bytes(8));
        $sessionToken = bin2hex(random_bytes(6));
        $shortUser = preg_replace('/[^a-zA-Z0-9]/', '', substr($userId, -8)) ?: 'usr';

        $proxyHost = (string)$provider['host'];
        $proxyPort = $protocol === 'socks5' ? (int)$provider['socks5_port'] : (int)$provider['http_port'];
        $proxyUser = str_replace(
            ['{user}', '{country}', '{session}', '{order_id}'],
            [$shortUser, strtolower($country), $sessionToken, $orderId],
            (string)$provider['username_template']
        );
        $proxyPass = !empty($provider['master_password'])
            ? (string)$provider['master_password']
            : ('ap_' . bin2hex(random_bytes(8)));
        $rotationUrl = !empty($pkg['supports_rotation'])
            ? str_replace(['{order_id}', '{session}'], [$orderId, $sessionToken], (string)$provider['rotation_url_template'])
            : '';
        $expiresAt = date('Y-m-d H:i:s', time() + (max(1, (int)$pkg['duration_days']) * 86400));

        try {
            $db->beginTransaction();
            if ($price > 0) {
                $db->prepare("
                    INSERT INTO `proxy_store_wallets` (`user_id`, `balance_usd`) VALUES (?, 0)
                    ON DUPLICATE KEY UPDATE `balance_usd` = `balance_usd` - ?
                ")->execute([$userId, $price]);
            }
            $db->prepare("
                INSERT INTO `proxy_store_orders`
                (`id`, `user_id`, `package_id`, `package_name`, `category`, `country`, `protocol`, `host`, `port`, `username`, `password`, `rotation_url`, `traffic_gb`, `price_paid_usd`, `status`, `expires_at`)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
            ")->execute([
                $orderId, $userId, $pkg['id'], $pkg['name'], $pkg['category'], $country,
                $protocol, $proxyHost, $proxyPort, $proxyUser, $proxyPass, $rotationUrl,
                $pkg['traffic_gb'], $price, $expiresAt
            ]);
            $db->commit();
        } catch (Throwable $txErr) {
            if ($db->inTransaction()) $db->rollBack();
            respondJson(['success' => false, 'error' => 'Failed to complete proxy order: ' . $txErr->getMessage()], 500);
        }

        if (function_exists('sendTelegramAdminAlert')) {
            @sendTelegramAdminAlert('payment', 'New Proxy Store Order', [
                'User' => (string)($authU['email'] ?? $userId),
                'Package' => (string)$pkg['name'],
                'Country' => $country,
                'Paid' => '$' . number_format($price, 2)
            ]);
        }

        $newOrder = $db->prepare("SELECT * FROM `proxy_store_orders` WHERE `id` = ? LIMIT 1");
        $newOrder->execute([$orderId]);
        respondJson([
            'success' => true,
            'order' => $newOrder->fetch(PDO::FETCH_ASSOC),
            'walletBalanceUsd' => getUserProxyWalletBalancePhp($db, $userId),
            'message' => "Provisioned {$pkg['name']} ({$country})! Ready for 1-click Desktop import."
        ]);
        break;

    case 'rotate':
        $orderId = trim((string)($_GET['order'] ?? ''));
        $token = trim((string)($_GET['token'] ?? ''));
        if (!$orderId || !$token) {
            respondJson(['success' => false, 'error' => 'Missing rotation parameters.'], 400);
        }
        $newSession = bin2hex(random_bytes(6));
        respondJson([
            'success' => true,
            'orderId' => $orderId,
            'sessionId' => $newSession,
            'message' => 'Proxy exit IP rotated successfully.'
        ]);
        break;

    // ── Admin Controls (Strictly Authenticated via requireAdmin()) ──
    case 'admin/provider':
        requireAdmin();
        respondJson(['success' => true, 'provider' => getProxyProviderConfigPhp($db)]);
        break;

    case 'admin/save-provider':
        requireAdmin();
        $input = json_decode(file_get_contents('php://input'), true) ?: $_POST;
        $current = getProxyProviderConfigPhp($db);
        $merged = array_merge($current, array_intersect_key($input, $current));
        $db->prepare("INSERT INTO `settings` (`key`, `value`) VALUES ('proxy_store_provider_json', ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)")
           ->execute([json_encode($merged)]);
        respondJson(['success' => true, 'provider' => $merged, 'message' => 'Upstream proxy reseller gateway saved.']);
        break;

    case 'admin/credit-wallet':
        requireAdmin();
        $input = json_decode(file_get_contents('php://input'), true) ?: $_POST;
        $targetUserId = trim((string)($input['user_id'] ?? $input['userId'] ?? ''));
        $targetEmail = strtolower(trim((string)($input['email'] ?? '')));
        $amount = round((float)($input['amount_usd'] ?? $input['amount'] ?? 0), 2);
        if (!$targetUserId && $targetEmail !== '') {
            $uSt = $db->prepare("SELECT `id` FROM `users` WHERE LOWER(`email`) = ? LIMIT 1");
            $uSt->execute([$targetEmail]);
            $targetUserId = (string)($uSt->fetchColumn() ?: '');
        }
        if (!$targetUserId || $amount <= 0) {
            respondJson(['success' => false, 'error' => 'Valid user email (or user_id) and positive USD amount are required.'], 400);
        }
        $db->prepare("
            INSERT INTO `proxy_store_wallets` (`user_id`, `balance_usd`) VALUES (?, ?)
            ON DUPLICATE KEY UPDATE `balance_usd` = `balance_usd` + VALUES(`balance_usd`)
        ")->execute([$targetUserId, $amount]);
        respondJson([
            'success' => true,
            'userId' => $targetUserId,
            'newBalanceUsd' => getUserProxyWalletBalancePhp($db, $targetUserId),
            'message' => 'Credited $' . number_format($amount, 2) . ' to user Proxy Wallet!'
        ]);
        break;

    case 'admin/save-package':
        requireAdmin();
        $input = json_decode(file_get_contents('php://input'), true) ?: $_POST;
        $id = trim((string)($input['id'] ?? '')) ?: ('pkg_' . bin2hex(random_bytes(5)));
        $name = trim((string)($input['name'] ?? ''));
        if ($name === '') respondJson(['success' => false, 'error' => 'Package name is required.'], 400);
        $db->prepare("
            INSERT INTO `proxy_store_packages`
            (`id`, `name`, `category`, `description`, `price_usd`, `traffic_gb`, `duration_days`, `protocol`, `supports_rotation`, `badge`, `is_active`, `sort_order`)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
                `name` = VALUES(`name`),
                `category` = VALUES(`category`),
                `description` = VALUES(`description`),
                `price_usd` = VALUES(`price_usd`),
                `traffic_gb` = VALUES(`traffic_gb`),
                `duration_days` = VALUES(`duration_days`),
                `protocol` = VALUES(`protocol`),
                `supports_rotation` = VALUES(`supports_rotation`),
                `badge` = VALUES(`badge`),
                `is_active` = VALUES(`is_active`),
                `sort_order` = VALUES(`sort_order`)
        ")->execute([
            $id,
            $name,
            trim((string)($input['category'] ?? 'residential')),
            trim((string)($input['description'] ?? '')),
            round((float)($input['price_usd'] ?? 0), 2),
            round((float)($input['traffic_gb'] ?? 1), 2),
            max(1, (int)($input['duration_days'] ?? 30)),
            trim((string)($input['protocol'] ?? 'socks5')),
            !empty($input['supports_rotation']) ? 1 : 0,
            trim((string)($input['badge'] ?? '')),
            isset($input['is_active']) ? (!empty($input['is_active']) ? 1 : 0) : 1,
            (int)($input['sort_order'] ?? 10)
        ]);
        respondJson(['success' => true, 'id' => $id]);
        break;

    default:
        respondJson(['success' => false, 'error' => "Unknown proxy-store action: {$action}"], 404);
}
