<?php
// ──────────────────────────────────────────────────────────────────
// AntiProfiles — Multi-Device Cloud Team Workspace & Distributed Profile Lock API
// Enables cross-PC team collaboration, folder/group-scoped RBAC roles,
// profile sharing, and lease-based Distributed Profile Locking (90s TTL)
// so two operators never launch the same profile simultaneously.
// ──────────────────────────────────────────────────────────────────

require_once __DIR__ . '/../helpers.php';

$rawBody = file_get_contents('php://input');
$input = json_decode($rawBody, true) ?: ($_POST ?: []);
$action = trim((string)($_GET['action'] ?? ($input['action'] ?? '')));

if ($action === '') {
    $reqPath = parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH) ?: '';
    if (preg_match('#/api/team(?:\\.php)?/(.+)$#i', $reqPath, $m)) {
        $action = trim($m[1], '/');
    }
}

$db = Database::getConnection();

function ensureCloudTeamTables(PDO $db): void {
    $driver = $db->getAttribute(PDO::ATTR_DRIVER_NAME);
    if ($driver === 'sqlite') {
        $db->exec("
            CREATE TABLE IF NOT EXISTS cloud_teams (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                owner_id TEXT NOT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS cloud_team_members (
                id TEXT PRIMARY KEY,
                team_id TEXT NOT NULL,
                user_id TEXT NOT NULL,
                email TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'operator',
                allowed_groups_json TEXT DEFAULT NULL,
                can_export_cookies INTEGER NOT NULL DEFAULT 0,
                joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(team_id, user_id)
            );
            CREATE TABLE IF NOT EXISTS cloud_team_invitations (
                id TEXT PRIMARY KEY,
                team_id TEXT NOT NULL,
                email TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'operator',
                allowed_groups_json TEXT DEFAULT NULL,
                token TEXT NOT NULL UNIQUE,
                status TEXT NOT NULL DEFAULT 'pending',
                invited_by TEXT NOT NULL,
                expires_at DATETIME NOT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS cloud_team_profiles (
                id TEXT PRIMARY KEY,
                team_id TEXT NOT NULL,
                profile_id TEXT NOT NULL,
                profile_name TEXT NOT NULL,
                group_name TEXT DEFAULT 'Default',
                shared_by TEXT NOT NULL,
                snapshot_meta_json TEXT DEFAULT NULL,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(team_id, profile_id)
            );
            CREATE TABLE IF NOT EXISTS cloud_profile_locks (
                profile_id TEXT PRIMARY KEY,
                team_id TEXT DEFAULT NULL,
                locked_by_user_id TEXT NOT NULL,
                locked_by_email TEXT NOT NULL,
                device_name TEXT DEFAULT 'Desktop',
                lock_token TEXT NOT NULL,
                acquired_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                expires_at DATETIME NOT NULL
            );
        ");
        return;
    }

    $db->exec("
        CREATE TABLE IF NOT EXISTS `cloud_teams` (
            `id` VARCHAR(50) NOT NULL PRIMARY KEY,
            `name` VARCHAR(120) NOT NULL,
            `owner_id` VARCHAR(64) NOT NULL,
            `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP,
            `updated_at` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            KEY `idx_ct_owner` (`owner_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    ");
    $db->exec("
        CREATE TABLE IF NOT EXISTS `cloud_team_members` (
            `id` VARCHAR(50) NOT NULL PRIMARY KEY,
            `team_id` VARCHAR(50) NOT NULL,
            `user_id` VARCHAR(64) NOT NULL,
            `email` VARCHAR(191) NOT NULL,
            `role` VARCHAR(24) NOT NULL DEFAULT 'operator',
            `allowed_groups_json` TEXT DEFAULT NULL,
            `can_export_cookies` TINYINT(1) NOT NULL DEFAULT 0,
            `joined_at` DATETIME DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY `uniq_ctm_team_user` (`team_id`, `user_id`),
            KEY `idx_ctm_user` (`user_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    ");
    $db->exec("
        CREATE TABLE IF NOT EXISTS `cloud_team_invitations` (
            `id` VARCHAR(50) NOT NULL PRIMARY KEY,
            `team_id` VARCHAR(50) NOT NULL,
            `email` VARCHAR(191) NOT NULL,
            `role` VARCHAR(24) NOT NULL DEFAULT 'operator',
            `allowed_groups_json` TEXT DEFAULT NULL,
            `token` VARCHAR(80) NOT NULL UNIQUE,
            `status` VARCHAR(20) NOT NULL DEFAULT 'pending',
            `invited_by` VARCHAR(64) NOT NULL,
            `expires_at` DATETIME NOT NULL,
            `created_at` DATETIME DEFAULT CURRENT_TIMESTAMP,
            KEY `idx_cti_team` (`team_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    ");
    $db->exec("
        CREATE TABLE IF NOT EXISTS `cloud_team_profiles` (
            `id` VARCHAR(50) NOT NULL PRIMARY KEY,
            `team_id` VARCHAR(50) NOT NULL,
            `profile_id` VARCHAR(64) NOT NULL,
            `profile_name` VARCHAR(191) NOT NULL,
            `group_name` VARCHAR(100) DEFAULT 'Default',
            `shared_by` VARCHAR(64) NOT NULL,
            `snapshot_meta_json` LONGTEXT DEFAULT NULL,
            `updated_at` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY `uniq_ctp_team_prof` (`team_id`, `profile_id`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    ");
    $db->exec("
        CREATE TABLE IF NOT EXISTS `cloud_profile_locks` (
            `profile_id` VARCHAR(64) NOT NULL PRIMARY KEY,
            `team_id` VARCHAR(50) DEFAULT NULL,
            `locked_by_user_id` VARCHAR(64) NOT NULL,
            `locked_by_email` VARCHAR(191) NOT NULL,
            `device_name` VARCHAR(120) DEFAULT 'Desktop',
            `lock_token` VARCHAR(80) NOT NULL,
            `acquired_at` DATETIME DEFAULT CURRENT_TIMESTAMP,
            `expires_at` DATETIME NOT NULL,
            KEY `idx_cpl_expires` (`expires_at`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    ");
}

try {
    ensureCloudTeamTables($db);
} catch (Throwable $e) {
    respondJson(['success' => false, 'error' => 'Team schema error: ' . $e->getMessage()], 500);
}

$authUser = getAuthenticatedUser();
if (!$authUser) {
    respondJson(['success' => false, 'error' => 'Authentication required.'], 401);
}

$userId = (string)$authUser['id'];
$userEmail = strtolower((string)($authUser['email'] ?? ''));

function getMemberRecord(PDO $db, string $teamId, string $userId): ?array {
    $st = $db->prepare("SELECT * FROM cloud_team_members WHERE team_id = ? AND user_id = ? LIMIT 1");
    $st->execute([$teamId, $userId]);
    $row = $st->fetch(PDO::FETCH_ASSOC);
    return $row ?: null;
}

switch ($action) {
    case 'workspaces':
    case 'list':
        $st = $db->prepare("
            SELECT t.id, t.name, t.owner_id, t.created_at, m.role, m.allowed_groups_json, m.can_export_cookies,
                   (SELECT COUNT(*) FROM cloud_team_members cm WHERE cm.team_id = t.id) AS member_count,
                   (SELECT COUNT(*) FROM cloud_team_profiles cp WHERE cp.team_id = t.id) AS shared_profile_count
            FROM cloud_teams t
            INNER JOIN cloud_team_members m ON m.team_id = t.id
            WHERE m.user_id = ?
            ORDER BY t.created_at DESC
        ");
        $st->execute([$userId]);
        respondJson(['success' => true, 'workspaces' => $st->fetchAll(PDO::FETCH_ASSOC)]);
        break;

    case 'create':
        $name = trim((string)($input['name'] ?? ''));
        if ($name === '') {
            respondJson(['success' => false, 'error' => 'Workspace name is required.'], 400);
        }
        $teamId = 'team_' . bin2hex(random_bytes(8));
        $memberId = 'tm_' . bin2hex(random_bytes(8));
        $db->prepare("INSERT INTO cloud_teams (id, name, owner_id) VALUES (?, ?, ?)")->execute([$teamId, $name, $userId]);
        $db->prepare("INSERT INTO cloud_team_members (id, team_id, user_id, email, role, can_export_cookies) VALUES (?, ?, ?, ?, 'owner', 1)")
           ->execute([$memberId, $teamId, $userId, $userEmail]);
        respondJson(['success' => true, 'workspace' => ['id' => $teamId, 'name' => $name, 'role' => 'owner']]);
        break;

    case 'invite':
        $teamId = trim((string)($input['team_id'] ?? $input['teamId'] ?? ''));
        $email = strtolower(trim((string)($input['email'] ?? '')));
        $role = strtolower(trim((string)($input['role'] ?? 'operator')));
        $allowedGroups = is_array($input['allowed_groups'] ?? null) ? $input['allowed_groups'] : null;

        if (!$teamId || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            respondJson(['success' => false, 'error' => 'Valid team_id and invitee email are required.'], 400);
        }
        if (!in_array($role, ['admin', 'operator', 'viewer'], true)) {
            $role = 'operator';
        }
        $actor = getMemberRecord($db, $teamId, $userId);
        if (!$actor || !in_array($actor['role'], ['owner', 'admin'], true)) {
            respondJson(['success' => false, 'error' => 'Only workspace owners or admins can invite members.'], 403);
        }

        $invId = 'tinv_' . bin2hex(random_bytes(8));
        $token = bin2hex(random_bytes(24));
        $expiresAt = date('Y-m-d H:i:s', strtotime('+7 days'));
        $db->prepare("
            INSERT INTO cloud_team_invitations (id, team_id, email, role, allowed_groups_json, token, status, invited_by, expires_at)
            VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)
        ")->execute([$invId, $teamId, $email, $role, $allowedGroups ? json_encode($allowedGroups) : null, $token, $userId, $expiresAt]);

        respondJson(['success' => true, 'invitation' => ['id' => $invId, 'email' => $email, 'role' => $role, 'token' => $token, 'expiresAt' => $expiresAt]]);
        break;

    case 'accept':
        $token = trim((string)($input['token'] ?? $_GET['token'] ?? ''));
        if (!$token) {
            respondJson(['success' => false, 'error' => 'Invitation token is required.'], 400);
        }
        $st = $db->prepare("SELECT * FROM cloud_team_invitations WHERE token = ? AND status = 'pending' LIMIT 1");
        $st->execute([$token]);
        $inv = $st->fetch(PDO::FETCH_ASSOC);
        if (!$inv || strtotime((string)$inv['expires_at']) < time()) {
            respondJson(['success' => false, 'error' => 'Invitation is invalid or expired.'], 400);
        }
        $memberId = 'tm_' . bin2hex(random_bytes(8));
        $db->prepare("
            INSERT INTO cloud_team_members (id, team_id, user_id, email, role, allowed_groups_json, can_export_cookies)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE role = VALUES(role), allowed_groups_json = VALUES(allowed_groups_json)
        ")->execute([$memberId, $inv['team_id'], $userId, $userEmail, $inv['role'], $inv['allowed_groups_json'], $inv['role'] === 'admin' ? 1 : 0]);
        $db->prepare("UPDATE cloud_team_invitations SET status = 'accepted' WHERE id = ?")->execute([$inv['id']]);
        respondJson(['success' => true, 'teamId' => $inv['team_id'], 'role' => $inv['role']]);
        break;

    case 'members':
        $teamId = trim((string)($_GET['team_id'] ?? $input['team_id'] ?? ''));
        $actor = getMemberRecord($db, $teamId, $userId);
        if (!$actor) {
            respondJson(['success' => false, 'error' => 'Access denied.'], 403);
        }
        $st = $db->prepare("SELECT id, team_id, user_id, email, role, allowed_groups_json, can_export_cookies, joined_at FROM cloud_team_members WHERE team_id = ? ORDER BY joined_at ASC");
        $st->execute([$teamId]);
        respondJson(['success' => true, 'members' => $st->fetchAll(PDO::FETCH_ASSOC)]);
        break;

    case 'share-profile':
        $teamId = trim((string)($input['team_id'] ?? $input['teamId'] ?? ''));
        $profileId = trim((string)($input['profile_id'] ?? $input['profileId'] ?? ''));
        $profileName = trim((string)($input['profile_name'] ?? $input['profileName'] ?? 'Shared Profile'));
        $groupName = trim((string)($input['group_name'] ?? $input['groupName'] ?? 'Default'));
        $snapshotMeta = $input['snapshot_meta'] ?? null;

        $actor = getMemberRecord($db, $teamId, $userId);
        if (!$actor || !in_array($actor['role'], ['owner', 'admin', 'operator'], true)) {
            respondJson(['success' => false, 'error' => 'Insufficient permissions to share profiles in this workspace.'], 403);
        }
        if (!$profileId) {
            respondJson(['success' => false, 'error' => 'profile_id is required.'], 400);
        }
        $recId = 'ctp_' . bin2hex(random_bytes(8));
        $db->prepare("
            INSERT INTO cloud_team_profiles (id, team_id, profile_id, profile_name, group_name, shared_by, snapshot_meta_json)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE profile_name = VALUES(profile_name), group_name = VALUES(group_name), snapshot_meta_json = VALUES(snapshot_meta_json)
        ")->execute([$recId, $teamId, $profileId, $profileName, $groupName, $userId, $snapshotMeta ? json_encode($snapshotMeta) : null]);
        respondJson(['success' => true, 'profileId' => $profileId, 'teamId' => $teamId]);
        break;

    case 'shared-profiles':
        $teamId = trim((string)($_GET['team_id'] ?? $input['team_id'] ?? ''));
        $actor = getMemberRecord($db, $teamId, $userId);
        if (!$actor) {
            respondJson(['success' => false, 'error' => 'Access denied.'], 403);
        }
        $allowedGroups = !empty($actor['allowed_groups_json']) ? json_decode($actor['allowed_groups_json'], true) : null;
        $st = $db->prepare("
            SELECT p.*, l.locked_by_user_id, l.locked_by_email, l.device_name AS lock_device, l.expires_at AS lock_expires_at
            FROM cloud_team_profiles p
            LEFT JOIN cloud_profile_locks l ON l.profile_id = p.profile_id AND l.expires_at > CURRENT_TIMESTAMP
            WHERE p.team_id = ?
            ORDER BY p.updated_at DESC
        ");
        $st->execute([$teamId]);
        $rows = $st->fetchAll(PDO::FETCH_ASSOC);
        if (is_array($allowedGroups) && count($allowedGroups) > 0 && !in_array($actor['role'], ['owner', 'admin'], true)) {
            $rows = array_values(array_filter($rows, fn($r) => in_array($r['group_name'], $allowedGroups, true)));
        }
        respondJson(['success' => true, 'profiles' => $rows]);
        break;

    // ── Distributed Profile Lock (Prevents Dual-Launch Cookie Corruption Across PCs) ──
    case 'lock/acquire':
        $profileId = trim((string)($input['profile_id'] ?? $input['profileId'] ?? ''));
        $teamId = trim((string)($input['team_id'] ?? $input['teamId'] ?? '')) ?: null;
        $deviceName = substr(trim((string)($input['device_name'] ?? $input['deviceName'] ?? 'Desktop')), 0, 100);
        $ttlSeconds = max(30, min(300, (int)($input['ttl_seconds'] ?? 90)));

        if (!$profileId) {
            respondJson(['success' => false, 'error' => 'profile_id is required.'], 400);
        }

        // Purge expired lock for this profile first
        $db->prepare("DELETE FROM cloud_profile_locks WHERE profile_id = ? AND expires_at <= CURRENT_TIMESTAMP")->execute([$profileId]);

        $chk = $db->prepare("SELECT * FROM cloud_profile_locks WHERE profile_id = ? LIMIT 1");
        $chk->execute([$profileId]);
        $existing = $chk->fetch(PDO::FETCH_ASSOC);

        if ($existing && $existing['locked_by_user_id'] !== $userId) {
            respondJson([
                'success' => false,
                'locked' => true,
                'error' => "Profile is currently in use by {$existing['locked_by_email']} ({$existing['device_name']}).",
                'lock' => [
                    'lockedByEmail' => $existing['locked_by_email'],
                    'deviceName' => $existing['device_name'],
                    'expiresAt' => $existing['expires_at']
                ]
            ], 423);
        }

        $lockToken = 'lck_' . bin2hex(random_bytes(16));
        $expiresAt = date('Y-m-d H:i:s', time() + $ttlSeconds);
        $db->prepare("DELETE FROM cloud_profile_locks WHERE profile_id = ?")->execute([$profileId]);
        $db->prepare("
            INSERT INTO cloud_profile_locks (profile_id, team_id, locked_by_user_id, locked_by_email, device_name, lock_token, expires_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        ")->execute([$profileId, $teamId, $userId, $userEmail, $deviceName, $lockToken, $expiresAt]);

        respondJson(['success' => true, 'locked' => true, 'lockToken' => $lockToken, 'expiresAt' => $expiresAt]);
        break;

    case 'lock/heartbeat':
        $profileId = trim((string)($input['profile_id'] ?? $input['profileId'] ?? ''));
        $lockToken = trim((string)($input['lock_token'] ?? $input['lockToken'] ?? ''));
        $ttlSeconds = max(30, min(300, (int)($input['ttl_seconds'] ?? 90)));
        $expiresAt = date('Y-m-d H:i:s', time() + $ttlSeconds);

        $upd = $db->prepare("UPDATE cloud_profile_locks SET expires_at = ? WHERE profile_id = ? AND locked_by_user_id = ? AND lock_token = ?");
        $upd->execute([$expiresAt, $profileId, $userId, $lockToken]);
        respondJson(['success' => $upd->rowCount() > 0, 'expiresAt' => $expiresAt]);
        break;

    case 'lock/release':
        $profileId = trim((string)($input['profile_id'] ?? $input['profileId'] ?? ''));
        $lockToken = trim((string)($input['lock_token'] ?? $input['lockToken'] ?? ''));
        if ($lockToken !== '') {
            $db->prepare("DELETE FROM cloud_profile_locks WHERE profile_id = ? AND locked_by_user_id = ? AND lock_token = ?")->execute([$profileId, $userId, $lockToken]);
        } else {
            $db->prepare("DELETE FROM cloud_profile_locks WHERE profile_id = ? AND locked_by_user_id = ?")->execute([$profileId, $userId]);
        }
        respondJson(['success' => true, 'released' => true]);
        break;

    case 'lock/status':
        $profileId = trim((string)($_GET['profile_id'] ?? $input['profile_id'] ?? ''));
        $st = $db->prepare("SELECT * FROM cloud_profile_locks WHERE profile_id = ? AND expires_at > CURRENT_TIMESTAMP LIMIT 1");
        $st->execute([$profileId]);
        $lock = $st->fetch(PDO::FETCH_ASSOC);
        respondJson(['success' => true, 'locked' => (bool)$lock, 'lock' => $lock ?: null]);
        break;

    default:
        respondJson(['success' => false, 'error' => "Unknown team action: {$action}"], 404);
}
