<?php
// ──────────────────────────────────────────────
// AntiProfiles — Central PHP Backend Configuration
// Supports MySQL / MariaDB and SQLite on aaPanel
// Loads optional local .env file (never committed to git) for production secrets
// ──────────────────────────────────────────────

if (!function_exists('apLoadEnvFile')) {
    function apLoadEnvFile(string $path): void {
        if (!is_file($path) || !is_readable($path)) return;
        $lines = @file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
        if (!is_array($lines)) return;
        foreach ($lines as $line) {
            $trimmed = trim($line);
            if ($trimmed === '' || $trimmed[0] === '#' || strpos($trimmed, '=') === false) continue;
            [$k, $v] = explode('=', $trimmed, 2);
            $k = trim($k);
            $v = trim($v);
            if ($k === '') continue;
            if ((strlen($v) >= 2) && (($v[0] === '"' && substr($v, -1) === '"') || ($v[0] === "'" && substr($v, -1) === "'"))) {
                $v = substr($v, 1, -1);
            }
            if (getenv($k) === false) {
                @putenv("{$k}={$v}");
                $_ENV[$k] = $v;
            }
        }
    }
    apLoadEnvFile(__DIR__ . '/.env');
}

if (!function_exists('apEnv')) {
    function apEnv(string $key, string $default = ''): string {
        $val = getenv($key);
        if ($val !== false && $val !== '') return (string)$val;
        if (isset($_ENV[$key]) && $_ENV[$key] !== '') return (string)$_ENV[$key];
        return $default;
    }
}

define('DB_DRIVER', apEnv('DB_DRIVER', 'mysql')); // 'mysql' or 'sqlite'
define('DB_HOST', apEnv('DB_HOST', '127.0.0.1'));
define('DB_PORT', apEnv('DB_PORT', '3306'));
define('DB_NAME', apEnv('DB_NAME', 'antidetactor'));
define('DB_USER', apEnv('DB_USER', 'antidetactor'));
define('DB_PASS', apEnv('DB_PASS', 'antidetactor'));

// SQLite Fallback Path (if DB_DRIVER == 'sqlite')
define('SQLITE_PATH', apEnv('SQLITE_PATH', __DIR__ . '/profilevault.sqlite'));

// Secret Key for JWT / Session Tokens (override via php-backend/.env -> JWT_SECRET on production!)
define('JWT_SECRET', apEnv('JWT_SECRET', 'profilevault_php_secret_key_88921_change_me'));

// CORS Allowed Origins (set CORS_ORIGIN=https://antiprofiles.com in .env to lock down browser CORS)
define('CORS_ORIGIN', apEnv('CORS_ORIGIN', 'https://antiprofiles.com'));

// App Info
define('APP_NAME', apEnv('APP_NAME', 'AntiProfiles'));
define('APP_VERSION', apEnv('APP_VERSION', '1.0.0'));
define('APP_URL', apEnv('APP_URL', 'https://antiprofiles.com'));
define('APP_BASE_URL', apEnv('APP_BASE_URL', 'https://antiprofiles.com'));


// Error reporting (disabled display in production to prevent stack trace leakage)
error_reporting(E_ALL);
ini_set('display_errors', '0');
ini_set('log_errors', '1');
