<?php
// ──────────────────────────────────────────────────────────────────
// AntiProfiles — Zero-Config Central E2E Cloud Session Vault API
// Stores client-encrypted (.apenc) AES-256-GCM browser session blobs
// Routes: /api/cloud-sync/upload | download | list | delete
// ──────────────────────────────────────────────────────────────────

require_once __DIR__ . '/../helpers.php';

sendJsonHeader();

$user = getAuthenticatedUser();
if (!$user) {
    respondJson(['success' => false, 'error' => 'Authentication required.'], 401);
}

$db = Database::getConnection();
$userId = (string)$user['id'];

$action = trim((string)($_GET['action'] ?? ''), '/');
if ($action === '') {
    $reqPath = parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH) ?: '';
    if (preg_match('#/api/cloud-sync(?:\.php)?/(.+)$#i', $reqPath, $m)) {
        $action = trim($m[1], '/');
    }
}

// Auto-create metadata table for encrypted cloud snapshots
try {
    $db->exec("
        CREATE TABLE IF NOT EXISTS `cloud_profile_snapshots` (
            `id` VARCHAR(64) NOT NULL PRIMARY KEY,
            `user_id` VARCHAR(64) NOT NULL,
            `profile_id` VARCHAR(100) NOT NULL,
            `remote_key` VARCHAR(191) NOT NULL UNIQUE,
            `version_num` INT NOT NULL DEFAULT 1,
            `sha256` VARCHAR(64) NOT NULL,
            `size_bytes` INT NOT NULL DEFAULT 0,
            `iv_hex` VARCHAR(64) DEFAULT '',
            `salt_hex` VARCHAR(128) DEFAULT '',
            `auth_tag_hex` VARCHAR(64) DEFAULT '',
            `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP,
            INDEX `idx_cps_profile` (`profile_id`, `version_num`),
            INDEX `idx_cps_user` (`user_id`)
        )
    ");
} catch (Throwable $e) {}

function ensureCloudVaultDirPhp(): string {
    $dir = dirname(__DIR__) . '/storage/cloud_vault';
    if (!is_dir($dir)) {
        @mkdir($dir, 0750, true);
    }
    $htaccess = $dir . '/.htaccess';
    if (!file_exists($htaccess)) {
        @file_put_contents($htaccess, "Order allow,deny\nDeny from all\n");
    }
    return $dir;
}

function sanitizeVaultKeyPhp(string $key): string {
    $safe = preg_replace('/[^a-zA-Z0-9._-]/', '_', trim($key));
    $safe = ltrim($safe, '.');
    if ($safe === '' || strlen($safe) > 180) {
        respondJson(['success' => false, 'error' => 'Invalid snapshot key.'], 400);
    }
    return $safe;
}

function userCanAccessProfileSnapshotPhp(PDO $db, string $userId, string $ownerUserId, string $profileId): bool {
    if ($ownerUserId === $userId) return true;
    try {
        $st = $db->prepare("
            SELECT 1
            FROM cloud_team_profiles p
            INNER JOIN cloud_team_members m ON m.team_id = p.team_id
            WHERE p.profile_id = ? AND m.user_id = ?
            LIMIT 1
        ");
        $st->execute([$profileId, $userId]);
        return (bool)$st->fetchColumn();
    } catch (Throwable $e) {
        return false;
    }
}

$vaultDir = ensureCloudVaultDirPhp();

switch ($action) {
    case 'upload':
        $raw = file_get_contents('php://input');
        $input = json_decode($raw, true);
        if (!is_array($input)) {
            respondJson(['success' => false, 'error' => 'Invalid JSON payload.'], 400);
        }
        $remoteKey = sanitizeVaultKeyPhp((string)($input['remote_key'] ?? $input['remoteKey'] ?? ''));
        $profileId = trim((string)($input['profile_id'] ?? $input['profileId'] ?? ''));
        $dataB64 = (string)($input['data_base64'] ?? $input['dataBase64'] ?? '');
        $versionNum = max(1, (int)($input['version_num'] ?? $input['versionNum'] ?? 1));
        $ivHex = trim((string)($input['iv_hex'] ?? $input['ivHex'] ?? ''));
        $saltHex = trim((string)($input['salt_hex'] ?? $input['saltHex'] ?? ''));
        $authTagHex = trim((string)($input['auth_tag_hex'] ?? $input['authTagHex'] ?? ''));

        if ($dataB64 === '') {
            respondJson(['success' => false, 'error' => 'Encrypted payload data_base64 is required.'], 400);
        }
        $binary = base64_decode($dataB64, true);
        if ($binary === false) {
            respondJson(['success' => false, 'error' => 'Invalid base64 payload.'], 400);
        }
        // Cap single snapshot at 25 MB to protect server disk/memory
        if (strlen($binary) > 25 * 1024 * 1024) {
            respondJson(['success' => false, 'error' => 'Snapshot exceeds 25 MB limit.'], 413);
        }

        // Derive profileId from remoteKey prefix if omitted
        if ($profileId === '' && preg_match('/^([^_]+)_v\d+/i', $remoteKey, $pm)) {
            $profileId = $pm[1];
        }
        if ($profileId === '') $profileId = 'unknown';

        $sha256 = hash('sha256', $binary);
        $targetPath = $vaultDir . '/' . $remoteKey;
        if (@file_put_contents($targetPath, $binary, LOCK_EX) === false) {
            respondJson(['success' => false, 'error' => 'Failed to persist encrypted snapshot on server.'], 500);
        }

        $snapId = 'snap_' . bin2hex(random_bytes(8));
        $db->prepare("
            INSERT INTO `cloud_profile_snapshots` (`id`, `user_id`, `profile_id`, `remote_key`, `version_num`, `sha256`, `size_bytes`, `iv_hex`, `salt_hex`, `auth_tag_hex`)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
                `sha256` = VALUES(`sha256`),
                `size_bytes` = VALUES(`size_bytes`),
                `iv_hex` = VALUES(`iv_hex`),
                `salt_hex` = VALUES(`salt_hex`),
                `auth_tag_hex` = VALUES(`auth_tag_hex`),
                `created_at` = CURRENT_TIMESTAMP
        ")->execute([$snapId, $userId, $profileId, $remoteKey, $versionNum, $sha256, strlen($binary), $ivHex, $saltHex, $authTagHex]);

        respondJson([
            'success' => true,
            'remoteKey' => $remoteKey,
            'sha256' => $sha256,
            'sizeBytes' => strlen($binary)
        ]);
        break;

    case 'download':
        $remoteKey = sanitizeVaultKeyPhp((string)($_GET['remote_key'] ?? $_GET['key'] ?? ''));
        $st = $db->prepare("SELECT * FROM `cloud_profile_snapshots` WHERE `remote_key` = ? LIMIT 1");
        $st->execute([$remoteKey]);
        $row = $st->fetch(PDO::FETCH_ASSOC);

        if (!$row) {
            respondJson(['success' => false, 'error' => 'Snapshot not found.'], 404);
        }
        if (!userCanAccessProfileSnapshotPhp($db, $userId, (string)$row['user_id'], (string)$row['profile_id'])) {
            respondJson(['success' => false, 'error' => 'Access denied for this snapshot.'], 403);
        }

        $targetPath = $vaultDir . '/' . $remoteKey;
        if (!is_file($targetPath)) {
            respondJson(['success' => false, 'error' => 'Encrypted blob missing from storage.'], 404);
        }
        $binary = file_get_contents($targetPath);
        respondJson([
            'success' => true,
            'remoteKey' => $remoteKey,
            'sha256' => $row['sha256'],
            'sizeBytes' => strlen($binary),
            'ivHex' => $row['iv_hex'],
            'saltHex' => $row['salt_hex'],
            'authTagHex' => $row['auth_tag_hex'],
            'versionNum' => (int)$row['version_num'],
            'dataBase64' => base64_encode($binary)
        ]);
        break;

    case 'list':
        $profileId = trim((string)($_GET['profile_id'] ?? $_GET['profileId'] ?? ''));
        if ($profileId === '') {
            respondJson(['success' => false, 'error' => 'profile_id is required.'], 400);
        }
        $st = $db->prepare("
            SELECT id, user_id, profile_id, remote_key, version_num, sha256, size_bytes, iv_hex, salt_hex, auth_tag_hex, created_at
            FROM `cloud_profile_snapshots`
            WHERE `profile_id` = ?
            ORDER BY `version_num` DESC, `created_at` DESC
            LIMIT 20
        ");
        $st->execute([$profileId]);
        $rows = $st->fetchAll(PDO::FETCH_ASSOC);
        $visible = [];
        foreach ($rows as $r) {
            if (userCanAccessProfileSnapshotPhp($db, $userId, (string)$r['user_id'], $profileId)) {
                $visible[] = $r;
            }
        }
        respondJson(['success' => true, 'snapshots' => $visible]);
        break;

    case 'delete':
        $input = json_decode(file_get_contents('php://input'), true) ?: $_POST;
        $remoteKey = sanitizeVaultKeyPhp((string)($input['remote_key'] ?? $input['remoteKey'] ?? $_GET['remote_key'] ?? ''));
        $st = $db->prepare("SELECT * FROM `cloud_profile_snapshots` WHERE `remote_key` = ? LIMIT 1");
        $st->execute([$remoteKey]);
        $row = $st->fetch(PDO::FETCH_ASSOC);

        if ($row) {
            if ((string)$row['user_id'] !== $userId) {
                respondJson(['success' => false, 'error' => 'Only the snapshot owner can delete it.'], 403);
            }
            $db->prepare("DELETE FROM `cloud_profile_snapshots` WHERE `remote_key` = ?")->execute([$remoteKey]);
        }
        $targetPath = $vaultDir . '/' . $remoteKey;
        if (is_file($targetPath)) {
            @unlink($targetPath);
        }
        respondJson(['success' => true, 'deleted' => true]);
        break;

    default:
        respondJson(['success' => false, 'error' => "Unknown cloud-sync action: {$action}"], 404);
}
