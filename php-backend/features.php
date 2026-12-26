<?php
// ──────────────────────────────────────────────
// AntiProfiles — Dedicated Software Features Catalog & Showcase
// ──────────────────────────────────────────────

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/helpers.php';

header('Content-Type: text/html; charset=utf-8');

$pdo = getDbConnection();

// ── Universal Auto-Capture CPA Affiliate & Referral Click Stream ──
$affTrackResult = captureAndRecordAffiliateClick($pdo);

// Load dynamic branding
$landingLogoUrl = '/brand-logo.png';
$landingFaviconUrl = '/favicon.ico';
try {
    if ($pdo) {
        $bStmt = $pdo->query("SELECT config_key, config_value FROM desktop_app_config WHERE config_key IN ('landing_logo_url', 'landing_favicon_url')");
        while ($b = $bStmt->fetch()) {
            if ($b['config_key'] === 'landing_logo_url' && !empty($b['config_value'])) {
                $landingLogoUrl = htmlspecialchars($b['config_value']);
            }
            if ($b['config_key'] === 'landing_favicon_url' && !empty($b['config_value'])) {
                $landingFaviconUrl = htmlspecialchars($b['config_value']);
            }
        }
    }
} catch (Throwable $e) {}
if ($landingLogoUrl === '/brand-logo.png' && is_file(__DIR__ . '/brand-logo.png')) {
    $landingLogoUrl = '/brand-logo.png?v=' . @filemtime(__DIR__ . '/brand-logo.png');
}
if ($landingFaviconUrl === '/favicon.ico' && is_file(__DIR__ . '/favicon.ico')) {
    $landingFaviconUrl = '/favicon.ico?v=' . @filemtime(__DIR__ . '/favicon.ico');
}

// Load dynamic features list
$allFeatures = [];
$featureCategories = [];
try {
    if ($pdo) {
        $allFeatures = getAllSoftwareFeatures($pdo, null, true);
        $featureCategories = getSoftwareFeatureCategories($pdo);
    }
} catch (Throwable $e) {
    $allFeatures = getDefaultSoftwareFeaturesList();
}
if (empty($allFeatures)) {
    $allFeatures = getDefaultSoftwareFeaturesList();
}

$catMeta = [
    'browser_profiles' => ['icon' => 'ico-layers', 'name' => 'Browser Profiles & Lifecycle', 'bg' => '#EFF6FF', 'fg' => '#2563EB'],
    'fingerprint' => ['icon' => 'ico-fingerprint', 'name' => 'Fingerprint Protection', 'bg' => '#EEF2FF', 'fg' => '#4F46E5'],
    'proxy_network' => ['icon' => 'ico-network', 'name' => 'Proxy & Network', 'bg' => '#F0F9FF', 'fg' => '#0284C7'],
    'automation' => ['icon' => 'ico-code', 'name' => 'Automation & API', 'bg' => '#F5F3FF', 'fg' => '#7C3AED'],
    'cookies_session' => ['icon' => 'ico-key', 'name' => 'Cookies & Sessions', 'bg' => '#FFFBEB', 'fg' => '#D97706'],
    'team_collab' => ['icon' => 'ico-users', 'name' => 'Team Collaboration', 'bg' => '#ECFDF5', 'fg' => '#059669'],
    'security_privacy' => ['icon' => 'ico-lock', 'name' => 'Security & Privacy', 'bg' => '#FEF2F2', 'fg' => '#DC2626'],
    'sync_cloud' => ['icon' => 'ico-cloud', 'name' => 'Sync & Cloud', 'bg' => '#F0FDFA', 'fg' => '#0D9488'],
    'ai_tools' => ['icon' => 'ico-sparkles', 'name' => 'AI & Smart Tools', 'bg' => '#FAF5FF', 'fg' => '#9333EA'],
    'extensions' => ['icon' => 'ico-puzzle', 'name' => 'Extensions & Add-ons', 'bg' => '#EFF6FF', 'fg' => '#2563EB'],
    'system_performance' => ['icon' => 'ico-zap', 'name' => 'Performance & Branding', 'bg' => '#FFFBEB', 'fg' => '#D97706'],
    'desktop_client' => ['icon' => 'ico-laptop', 'name' => 'Desktop Application', 'bg' => '#F1F5F9', 'fg' => '#334155']
];

function resolveFeatureSvgIcon(array $feat, array $catMeta): array {
    $cat = $feat['category'] ?? 'browser_profiles';
    $meta = $catMeta[$cat] ?? ['icon' => 'ico-zap', 'bg' => '#EFF6FF', 'fg' => '#2563EB'];
    $hay = strtolower(($feat['name'] ?? '') . ' ' . ($feat['keywords'] ?? '') . ' ' . ($feat['short_desc'] ?? ''));

    $icon = $meta['icon'];
    if (preg_match('/fingerprint|canvas|webgl|audio|font|clientrect|hardware|gpu|spoof/', $hay)) {
        $icon = 'ico-fingerprint';
    } elseif (preg_match('/webrtc|leak|shield|stealth|anti-detect|mask/', $hay)) {
        $icon = 'ico-shield';
    } elseif (preg_match('/proxy|socks|http|geo|dns|timezone|ip\b/', $hay)) {
        $icon = 'ico-network';
    } elseif (preg_match('/puppeteer|playwright|selenium|cdp|api|webhook|script|automat/', $hay)) {
        $icon = 'ico-code';
    } elseif (preg_match('/cookie|session|token|import|export|warm/', $hay)) {
        $icon = 'ico-key';
    } elseif (preg_match('/team|rbac|role|member|share|collab|workspace/', $hay)) {
        $icon = 'ico-users';
    } elseif (preg_match('/encrypt|2fa|vault|password|security|audit|privacy|lock/', $hay)) {
        $icon = 'ico-lock';
    } elseif (preg_match('/cloud|sync|backup|storage/', $hay)) {
        $icon = 'ico-cloud';
    } elseif (preg_match('/ai\b|smart|assistant|intelligen/', $hay)) {
        $icon = 'ico-sparkles';
    } elseif (preg_match('/extension|addon|add-on|plugin|chrome store/', $hay)) {
        $icon = 'ico-puzzle';
    } elseif (preg_match('/folder|tag|group|bulk|trash|organize|clone|template/', $hay)) {
        $icon = 'ico-folder';
    } elseif (preg_match('/windows|macos|linux|desktop|updater|shortcut|native|kernel/', $hay)) {
        $icon = 'ico-laptop';
    } elseif (preg_match('/fast|speed|performance|memory|ram|cpu|accelerat/', $hay)) {
        $icon = 'ico-zap';
    }
    return ['icon' => $icon, 'bg' => $meta['bg'], 'fg' => $meta['fg']];
}

// Count per category
$catCounts = [];
foreach ($allFeatures as $f) {
    $cKey = $f['category'] ?? 'other';
    $catCounts[$cKey] = ($catCounts[$cKey] ?? 0) + 1;
}

$activeCategory = strtolower($_GET['category'] ?? 'all');
?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>All Features & Tools (52 Capabilities) — AntiProfiles Anti-Detect Browser</title>
    <meta name="description" content="Explore all 52 audited features of AntiProfiles: Canvas noise, WebGL masking, WebRTC leak shield, CDP Automation, SOCKS5 proxies, Cookie robot, Dual Chromium/Firefox engines, and Team RBAC.">
    <meta name="keywords" content="antidetect browser features, fingerprint protection, canvas noise, webrtc leak protection, puppeteer automation, playwright browser, multi accounting browser">
    <meta name="robots" content="index, follow">
    <link rel="canonical" href="https://antiprofiles.com/features">

    <!-- Open Graph / Social Sharing -->
    <meta property="og:type" content="website">
    <meta property="og:title" content="All Features & Tools (52 Capabilities) — AntiProfiles Anti-Detect Browser">
    <meta property="og:description" content="Explore all 52 audited features of AntiProfiles: Canvas noise, WebGL masking, WebRTC leak shield, CDP Automation, SOCKS5 proxies, Cookie robot, and Team RBAC.">
    <meta property="og:url" content="https://antiprofiles.com/features">
    <meta property="og:image" content="/brand-logo.png">

    <!-- Twitter Meta -->
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="All Features & Tools (52 Capabilities) — AntiProfiles">
    <meta name="twitter:description" content="Explore all 52 audited features of AntiProfiles Anti-Detect Browser.">
    <meta name="twitter:image" content="/brand-logo.png">

    <!-- Favicons -->
    <link rel="icon" type="image/png" sizes="32x32" href="<?php echo $landingFaviconUrl; ?>">
    <link rel="shortcut icon" type="image/x-icon" href="<?php echo $landingFaviconUrl; ?>">
    <link rel="apple-touch-icon" sizes="180x180" href="<?php echo $landingFaviconUrl; ?>">

    <!-- Google Fonts -->
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Outfit:wght@600;700;800;900&display=swap" rel="stylesheet">

    <!-- JSON-LD Structured Data for SEO / AEO -->
    <script type="application/ld+json">
    {
      "@context": "https://schema.org",
      "@type": "WebPage",
      "name": "AntiProfiles Software Features Catalog",
      "description": "Comprehensive catalog of 52 isolated browsing, fingerprint spoofing, and automation capabilities in AntiProfiles.",
      "url": "https://antiprofiles.com/features",
      "mainEntity": {
        "@type": "ItemList",
        "itemListElement": [
          <?php 
          $schemaItems = [];
          $idx = 1;
          foreach ($allFeatures as $sf) {
              $schemaItems[] = json_encode([
                  '@type' => 'ListItem',
                  'position' => $idx++,
                  'name' => $sf['name'],
                  'description' => $sf['short_desc']
              ]);
          }
          echo implode(",\n          ", $schemaItems);
          ?>
        ]
      }
    }
    </script>

    <style>
        :root {
            color-scheme: light;
            --bg-body: #F8FAFC;
            --bg-card: #FFFFFF;
            --bg-input: #FFFFFF;
            --border: #E5E7EB;
            --border-hover: #93C5FD;
            --primary: #2563EB;
            --primary-hover: #1D4ED8;
            --accent: #4F46E5;
            --text-main: #0F172A;
            --text-muted: #475569;
        }

        * { box-sizing: border-box; margin: 0; padding: 0; }
        
        body {
            background-color: #FFFFFF;
            color: var(--text-main);
            font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
            line-height: 1.65;
            -webkit-font-smoothing: antialiased;
            overflow-x: hidden;
        }

        .container {
            max-width: 1220px;
            margin: 0 auto;
            padding: 0 24px;
        }

        /* Clean White SaaS Navbar */
        .navbar {
            position: sticky;
            top: 0;
            z-index: 1000;
            padding: 13px 0;
            background: rgba(255, 255, 255, 0.96);
            backdrop-filter: blur(16px);
            -webkit-backdrop-filter: blur(16px);
            border-bottom: 1px solid #E5E7EB;
            box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
        }
        .nav-inner {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 16px;
        }
        .nav-links {
            display: flex;
            gap: 6px;
            list-style: none;
            align-items: center;
        }
        .nav-links a {
            color: #4B5563;
            text-decoration: none;
            font-size: 14px;
            font-weight: 500;
            padding: 7px 13px;
            border-radius: 8px;
            transition: color 0.16s ease, background-color 0.16s ease;
        }
        .nav-links a:hover {
            color: #0F172A;
            background: #F3F4F6;
        }
        .nav-links a.active {
            color: #2563EB;
            background: #EFF6FF;
            font-weight: 600;
        }

        .btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
            padding: 9px 18px;
            border-radius: 8px;
            font-size: 13.5px;
            font-weight: 600;
            cursor: pointer;
            text-decoration: none;
            transition: all 0.16s ease;
            border: 1px solid transparent;
        }
        .btn-primary {
            background: #2563EB;
            border-color: #2563EB;
            color: #FFFFFF;
            box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
        }
        .btn-primary:hover {
            background: #1D4ED8;
            border-color: #1D4ED8;
            box-shadow: 0 4px 12px rgba(37, 99, 235, 0.24);
            transform: translateY(-1px);
        }
        .btn-outline {
            background: #FFFFFF;
            color: #374151;
            border: 1px solid #D1D5DB;
            box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
        }
        .btn-outline:hover {
            border-color: #9CA3AF;
            color: #0F172A;
            background: #F9FAFB;
        }

        /* Hero Header — Soft White-to-Blue Wash matching Landing Page */
        .features-hero-band {
            background:
                radial-gradient(ellipse 65% 70% at 80% 25%, rgba(99, 102, 241, 0.10) 0%, transparent 65%),
                radial-gradient(ellipse 50% 55% at 15% 25%, rgba(14, 165, 233, 0.06) 0%, transparent 60%),
                linear-gradient(135deg, #FFFFFF 0%, #F7F9FF 55%, #EEF2FF 100%);
            border-bottom: 1px solid #EEF2F7;
            padding: 64px 0 48px 0;
            margin-bottom: 36px;
        }
        .features-hero {
            text-align: center;
            position: relative;
        }
        .hero-badge {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            padding: 5px 14px;
            border-radius: 999px;
            background: #EFF6FF;
            border: 1px solid #DBEAFE;
            color: #2563EB;
            font-size: 11.5px;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.08em;
            margin-bottom: 16px;
        }
        .features-hero h1 {
            font-family: 'Outfit', sans-serif;
            font-size: clamp(30px, 3.8vw, 44px);
            font-weight: 800;
            color: #0F172A;
            line-height: 1.15;
            margin-bottom: 14px;
            letter-spacing: -0.025em;
        }
        .features-hero h1 span {
            color: #2563EB;
        }
        .features-hero p {
            font-size: 16px;
            color: #475569;
            max-width: 680px;
            margin: 0 auto;
            line-height: 1.65;
        }

        /* Search & Filter Toolbar */
        .filter-toolbar {
            background: #FFFFFF;
            border: 1px solid #E5E7EB;
            border-radius: 16px;
            padding: 22px 24px;
            margin-bottom: 32px;
            box-shadow: 0 4px 20px rgba(15, 23, 42, 0.04);
        }
        .search-wrapper {
            position: relative;
            margin-bottom: 18px;
        }
        .search-input {
            width: 100%;
            padding: 13px 44px 13px 44px;
            background: #F8FAFC;
            border: 1px solid #D1D5DB;
            border-radius: 10px;
            color: #0F172A;
            font-size: 14.5px;
            outline: none;
            transition: all 0.16s ease;
        }
        .search-input::placeholder { color: #94A3B8; }
        .search-input:focus {
            background: #FFFFFF;
            border-color: #2563EB;
            box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.12);
        }
        .search-icon {
            position: absolute;
            left: 16px;
            top: 50%;
            transform: translateY(-50%);
            font-size: 16px;
            pointer-events: none;
            color: #64748B;
        }
        .search-clear {
            position: absolute;
            right: 14px;
            top: 50%;
            transform: translateY(-50%);
            background: #E5E7EB;
            border: none;
            color: #475569;
            border-radius: 50%;
            width: 24px;
            height: 24px;
            font-size: 12px;
            cursor: pointer;
            display: none;
            align-items: center;
            justify-content: center;
        }
        .search-clear:hover { background: #CBD5E1; color: #0F172A; }

        .category-pills {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
        }
        .cat-pill {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 7px 14px;
            border-radius: 999px;
            font-size: 12.5px;
            font-weight: 600;
            cursor: pointer;
            border: 1px solid #E5E7EB;
            background: #F8FAFC;
            color: #475569;
            transition: all 0.16s ease;
            text-decoration: none;
        }
        .ft-ico {
            display: inline-block;
            vertical-align: middle;
            flex-shrink: 0;
            fill: none;
            stroke: currentColor;
            stroke-width: 1.9;
            stroke-linecap: round;
            stroke-linejoin: round;
        }
        .cat-pill:hover {
            color: #0F172A;
            border-color: #CBD5E1;
            background: #F1F5F9;
        }
        .cat-pill.active {
            border-color: #2563EB;
            background: #2563EB;
            color: #FFFFFF;
            box-shadow: 0 2px 8px rgba(37, 99, 235, 0.25);
        }

        /* Features Grid */
        .features-grid {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
            gap: 20px;
            margin-bottom: 56px;
        }
        .feature-card {
            background: #FFFFFF;
            border: 1px solid #E5E7EB;
            border-radius: 14px;
            padding: 24px;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            position: relative;
            box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
            transition: transform 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
        }
        .feature-card:hover {
            transform: translateY(-3px);
            border-color: #93C5FD;
            box-shadow: 0 12px 28px rgba(37, 99, 235, 0.08);
        }
        .card-header-meta {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            margin-bottom: 14px;
            gap: 8px;
        }
        .card-cat-tag {
            font-size: 11px;
            font-weight: 600;
            text-transform: uppercase;
            letter-spacing: 0.04em;
            padding: 3px 9px;
            border-radius: 6px;
            background: #F3F4F6;
            color: #4B5563;
            border: 1px solid #E5E7EB;
        }
        .card-badge {
            font-size: 11px;
            font-weight: 700;
            padding: 3px 9px;
            border-radius: 6px;
            background: #EFF6FF;
            color: #2563EB;
            border: 1px solid #DBEAFE;
        }
        .card-title-box {
            display: flex;
            align-items: center;
            gap: 13px;
            margin-bottom: 10px;
        }
        .card-icon {
            width: 42px;
            height: 42px;
            border-radius: 10px;
            background: #EEF2FF;
            border: 1px solid #DBEAFE;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 20px;
            flex-shrink: 0;
        }
        .card-title {
            font-family: 'Outfit', sans-serif;
            font-size: 16.5px;
            font-weight: 700;
            color: #0F172A;
            line-height: 1.3;
        }
        .card-desc {
            color: #475569;
            font-size: 13.5px;
            line-height: 1.6;
            margin-bottom: 16px;
        }
        .card-footer {
            padding-top: 12px;
            border-top: 1px solid #F1F5F9;
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-size: 12px;
        }

        /* Bottom CTA */
        .bottom-cta {
            background: linear-gradient(135deg, #EFF6FF 0%, #FFFFFF 100%);
            border: 1px solid #DBEAFE;
            border-radius: 20px;
            padding: 44px 32px;
            text-align: center;
            margin-bottom: 72px;
            box-shadow: 0 8px 30px rgba(37, 99, 235, 0.06);
        }
        .bottom-cta h2 {
            font-family: 'Outfit', sans-serif;
            font-size: clamp(24px, 3vw, 32px);
            font-weight: 800;
            color: #0F172A;
            margin-bottom: 10px;
            letter-spacing: -0.02em;
        }
        .bottom-cta p {
            color: #475569;
            font-size: 15.5px;
            max-width: 560px;
            margin: 0 auto 26px auto;
        }

        /* Footer */
        footer {
            background: #F9FAFB;
            padding: 36px 0;
            border-top: 1px solid #E5E7EB;
            text-align: center;
            color: #6B7280;
            font-size: 13px;
        }
        footer a {
            color: #4B5563;
            text-decoration: none;
            margin: 0 10px;
            transition: color 0.16s;
        }
        footer a:hover {
            color: #2563EB;
        }

        /* Responsive */
        @media (max-width: 860px) {
            .nav-links { display: none; }
        }
        @media (max-width: 768px) {
            .features-hero-band { padding: 48px 0 36px; }
            .features-grid { grid-template-columns: 1fr; }
            .filter-toolbar { padding: 18px; }
        }
    </style>
</head>
<body>

    <!-- Modern Lucide-Style Vector SVG Icon Sprite -->
    <svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden;">
        <defs>
            <symbol id="ico-sparkles" viewBox="0 0 24 24"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M19 3v3"/><path d="M20.5 4.5h-3"/></symbol>
            <symbol id="ico-layers" viewBox="0 0 24 24"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></symbol>
            <symbol id="ico-fingerprint" viewBox="0 0 24 24"><path d="M2 12C2 6.5 6.5 2 12 2a10 10 0 0 1 8 4"/><path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2"/><path d="M8.65 22c.21-.66.45-1.32.57-2"/><path d="M9 6.8a6 6 0 0 1 9 5.2v2"/><path d="M15 12v4a6 6 0 0 1-1.5 4"/><path d="M12 10v4a10 10 0 0 1-1.5 5.2"/><path d="M22 12a10 10 0 0 1-.5 3.2"/></symbol>
            <symbol id="ico-shield" viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/></symbol>
            <symbol id="ico-network" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18"/><path d="M12 3a14 14 0 0 0 0 18"/></symbol>
            <symbol id="ico-code" viewBox="0 0 24 24"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></symbol>
            <symbol id="ico-key" viewBox="0 0 24 24"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></symbol>
            <symbol id="ico-users" viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></symbol>
            <symbol id="ico-lock" viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></symbol>
            <symbol id="ico-cloud" viewBox="0 0 24 24"><path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/></symbol>
            <symbol id="ico-puzzle" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/></symbol>
            <symbol id="ico-folder" viewBox="0 0 24 24"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></symbol>
            <symbol id="ico-zap" viewBox="0 0 24 24"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></symbol>
            <symbol id="ico-laptop" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M2 20h20"/></symbol>
            <symbol id="ico-search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></symbol>
            <symbol id="ico-download" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></symbol>
            <symbol id="ico-refresh" viewBox="0 0 24 24"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></symbol>
        </defs>
    </svg>

    <!-- Sticky Navbar -->
    <nav class="navbar">
        <div class="container nav-inner">
            <a href="/" class="logo" style="display: inline-flex; align-items: center; gap: 10px; text-decoration: none;">
                <img src="/favicon.png" alt="AntiProfiles" style="height: 36px; width: 36px; object-fit: contain; flex-shrink: 0;" onerror="this.onerror=null; this.src='/logo.png';">
                <span style="font-family: 'Outfit', sans-serif; font-weight: 800; font-size: 20px; letter-spacing: 0.02em; color: #0F172A; line-height: 1;">ANTI<span style="color: #2563EB;">PROFILES</span></span>
            </a>
            <ul class="nav-links">
                <li><a href="/">Home</a></li>
                <li><a href="/features" class="active">Features</a></li>
                <li><a href="/#pricing">Pricing</a></li>
                <li><a href="/#how-it-works">How It Works</a></li>
                <li><a href="/#downloads">Downloads</a></li>
                <li><a href="/#faq">FAQ</a></li>
            </ul>
            <div style="display: flex; gap: 10px; align-items: center;">
                <a href="/login" style="padding: 8px 14px; font-size: 13.5px; font-weight: 600; color: #374151; text-decoration: none;">Login</a>
                <a href="/register" class="btn btn-primary" style="padding: 9px 18px; font-size: 13.5px;">Get Started Free &rarr;</a>
            </div>
        </div>
    </nav>

    <!-- Hero Band -->
    <section class="features-hero-band">
        <div class="container features-hero">
            <div class="hero-badge">
                <span>COMPLETE CAPABILITY MATRIX</span>
            </div>
            <h1>All AntiProfiles Desktop <span>Capabilities &amp; Shields</span></h1>
            <p>Explore all 52 advanced privacy layers, hardware spoofing engines, proxy managers, automation drivers, and team collaboration tools built into AntiProfiles.</p>
        </div>
    </section>

    <!-- Main Content -->
    <main class="container">

        <!-- Search & Filter Toolbar -->
        <div class="filter-toolbar">
            <!-- Live Search Bar -->
            <div class="search-wrapper">
                <input 
                    type="text" 
                    id="featureSearchInput" 
                    class="search-input"
                    placeholder="Search all 52 features (e.g. WebRTC, Canvas, WebGL, Puppeteer, SOCKS5, Cookie Robot, Cloud Sync...)"
                    oninput="filterSoftwareFeaturesLive()"
                />
                <span class="search-icon"><svg class="ft-ico" width="16" height="16" aria-hidden="true"><use href="#ico-search"></use></svg></span>
                <button id="featureSearchClearBtn" class="search-clear" onclick="clearFeatureSearch()">✕</button>
            </div>

            <!-- Category Filter Pills -->
            <div class="category-pills" id="featureCategoryPillsContainer">
                <button 
                    class="cat-pill <?php echo ($activeCategory === 'all') ? 'active' : ''; ?>" 
                    onclick="setFeatureCategoryFilter('all', this)">
                    <svg class="ft-ico" width="14" height="14" aria-hidden="true"><use href="#ico-sparkles"></use></svg>
                    <span>All Features (<span id="totalPillCount"><?php echo count($allFeatures); ?></span>)</span>
                </button>
                <?php
                foreach ($catMeta as $cKey => $cData) {
                    $cnt = $catCounts[$cKey] ?? 0;
                    if ($cnt === 0) continue;
                    $isActive = ($activeCategory === $cKey) ? 'active' : '';
                    echo '<button class="cat-pill ' . $isActive . '" data-category="' . htmlspecialchars($cKey) . '" onclick="setFeatureCategoryFilter(\'' . htmlspecialchars($cKey) . '\', this)"><svg class="ft-ico" width="14" height="14" aria-hidden="true"><use href="#' . htmlspecialchars($cData['icon']) . '"></use></svg><span>' . htmlspecialchars($cData['name']) . ' (' . $cnt . ')</span></button>';
                }
                ?>
            </div>

            <!-- Active Filter Counter Status -->
            <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 16px; padding-top: 14px; border-top: 1px solid #F1F5F9; font-size: 13px; color: #64748B;">
                <div>
                    Showing <strong id="featuresCountVisible" style="color: #2563EB;"><?php echo count($allFeatures); ?></strong> of <strong id="featuresCountTotal" style="color: #0F172A;"><?php echo count($allFeatures); ?></strong> verified software capabilities
                </div>
                <div id="activeFilterBadge" style="display: none; align-items: center;">
                    <span style="background: #EFF6FF; color: #2563EB; border: 1px solid #DBEAFE; padding: 2px 10px; border-radius: 6px; font-weight: 600; font-size: 12px;" id="activeFilterText">All</span>
                    <button onclick="resetFeatureFilters()" style="background: none; border: none; color: #475569; cursor: pointer; text-decoration: underline; margin-left: 8px; font-size: 12px;">Reset</button>
                </div>
            </div>
        </div>

        <!-- 52 Features Showcase Grid -->
        <div class="features-grid" id="allFeaturesGrid">
            <?php foreach ($allFeatures as $feat): 
                $fCat = $feat['category'] ?? 'browser_profiles';
                $fCatName = $feat['category_name'] ?? 'Feature';
                $fName = $feat['name'] ?? 'Feature Name';
                $fDesc = $feat['short_desc'] ?? '';
                $fFullDesc = $feat['full_desc'] ?? '';
                $fIcon = $feat['icon'] ?? '⚡';
                $fBadge = $feat['badge'] ?? '';
                $fKeywords = $feat['keywords'] ?? '';
                $fDocUrl = $feat['doc_url'] ?? '/#downloads';
                $svgMeta = resolveFeatureSvgIcon($feat, $catMeta);
            ?>
            <div class="feature-card software-feature-card" 
                 data-id="<?php echo htmlspecialchars($feat['id']); ?>"
                 data-category="<?php echo htmlspecialchars($fCat); ?>"
                 data-name="<?php echo htmlspecialchars(strtolower($fName)); ?>"
                 data-desc="<?php echo htmlspecialchars(strtolower($fDesc . ' ' . $fFullDesc)); ?>"
                 data-keywords="<?php echo htmlspecialchars(strtolower($fKeywords)); ?>">
                
                <div>
                    <!-- Top Category & Highlight Badge -->
                    <div class="card-header-meta">
                        <span class="card-cat-tag">
                            <?php echo htmlspecialchars($fCatName); ?>
                        </span>
                        <?php if (!empty($fBadge)): ?>
                        <span class="card-badge">
                            <?php echo htmlspecialchars($fBadge); ?>
                        </span>
                        <?php endif; ?>
                    </div>

                    <!-- Icon & Title -->
                    <div class="card-title-box">
                        <div class="card-icon" style="background: <?php echo htmlspecialchars($svgMeta['bg']); ?>; color: <?php echo htmlspecialchars($svgMeta['fg']); ?>; border-color: transparent;">
                            <svg class="ft-ico" width="20" height="20" aria-hidden="true"><use href="#<?php echo htmlspecialchars($svgMeta['icon']); ?>"></use></svg>
                        </div>
                        <h3 class="card-title">
                            <?php echo htmlspecialchars($fName); ?>
                        </h3>
                    </div>

                    <!-- Description -->
                    <p class="card-desc">
                        <?php echo htmlspecialchars($fDesc); ?>
                    </p>
                </div>

                <!-- Footer Platforms & Learn More -->
                <div class="card-footer">
                    <div style="color: #64748B; display: flex; align-items: center; gap: 6px;">
                        <svg class="ft-ico" width="14" height="14" aria-hidden="true"><use href="#ico-laptop"></use></svg>
                        <span style="font-weight: 600; color: #64748B;">Win • Mac • Linux (64/ARM)</span>
                    </div>
                    <a href="/#downloads" style="color: #2563EB; font-weight: 700; text-decoration: none; display: inline-flex; align-items: center; gap: 4px;">
                        <span>Get App</span>
                        <span>→</span>
                    </a>
                </div>
            </div>
            <?php endforeach; ?>
        </div>

        <!-- No Features Found Empty State -->
        <div id="noFeaturesFoundMessage" style="display: none; background: #F8FAFC; border: 1px dashed #CBD5E1; border-radius: 16px; padding: 48px 24px; text-align: center; margin-bottom: 56px;">
            <div style="width: 52px; height: 52px; border-radius: 14px; background: #EFF6FF; color: #2563EB; display: inline-flex; align-items: center; justify-content: center; margin-bottom: 14px;">
                <svg class="ft-ico" width="24" height="24" aria-hidden="true"><use href="#ico-search"></use></svg>
            </div>
            <h3 style="font-size: 20px; color: #0F172A; margin-bottom: 8px;">No matching features found</h3>
            <p style="color: #475569; font-size: 14px; max-width: 480px; margin: 0 auto 20px;">
                We couldn't find any software feature matching your search term. Try another keyword or reset your filter.
            </p>
            <button onclick="resetFeatureFilters()" class="btn btn-primary" style="padding: 10px 24px; font-size: 14px;">
                <svg class="ft-ico" width="15" height="15" aria-hidden="true"><use href="#ico-refresh"></use></svg>
                <span>Reset Search &amp; Show All 52 Features</span>
            </button>
        </div>

        <!-- Bottom CTA -->
        <section class="bottom-cta">
            <h2>Ready to Supercharge Your Multi-Accounting?</h2>
            <p>Download the AntiProfiles desktop application for Windows, macOS (Intel &amp; Apple Silicon), and Linux.</p>
            <div style="display: flex; gap: 14px; justify-content: center; flex-wrap: wrap;">
                <a href="/#downloads" class="btn btn-primary" style="padding: 13px 28px; font-size: 14.5px;">
                    <svg class="ft-ico" width="16" height="16" aria-hidden="true"><use href="#ico-download"></use></svg>
                    <span>Download AntiProfiles Desktop</span>
                </a>
                <a href="/register" class="btn btn-outline" style="padding: 13px 26px; font-size: 14.5px;">Start Free Trial</a>
            </div>
        </section>
    </main>

    <!-- Footer -->
    <footer>
        <div class="container">
            <p style="margin-bottom: 12px;">© <?php echo date('Y'); ?> AntiProfiles. All rights reserved. Enterprise-grade isolated browser management.</p>
            <div>
                <a href="/">Home</a>
                <a href="/features">All Features (52)</a>
                <a href="/#downloads">Downloads</a>
                <a href="/#pricing">Pricing</a>
                <a href="/privacy">Privacy Policy</a>
                <a href="/terms">Terms of Service</a>
                <a href="/sitemap.html">HTML Sitemap</a>
            </div>
        </div>
    </footer>

    <!-- Interactive Search & Filtering Script -->
    <script>
    (function() {
        let currentCategory = '<?php echo htmlspecialchars($activeCategory); ?>' || 'all';

        window.setFeatureCategoryFilter = function(category, btnElement) {
            currentCategory = category;
            
            document.querySelectorAll('.cat-pill').forEach(btn => {
                btn.classList.remove('active');
            });

            if (btnElement) {
                btnElement.classList.add('active');
            }

            filterSoftwareFeaturesLive();
        };

        window.filterSoftwareFeaturesLive = function() {
            const searchInput = document.getElementById('featureSearchInput');
            const clearBtn = document.getElementById('featureSearchClearBtn');
            const query = (searchInput ? searchInput.value : '').trim().toLowerCase();
            
            if (clearBtn) {
                clearBtn.style.display = query.length > 0 ? 'inline-flex' : 'none';
            }

            const cards = document.querySelectorAll('.software-feature-card');
            let visibleCount = 0;

            cards.forEach(card => {
                const cardCat = card.getAttribute('data-category') || '';
                const cardName = card.getAttribute('data-name') || '';
                const cardDesc = card.getAttribute('data-desc') || '';
                const cardKeywords = card.getAttribute('data-keywords') || '';

                const matchesCat = (currentCategory === 'all' || cardCat === currentCategory);
                const matchesSearch = (!query || cardName.indexOf(query) !== -1 || cardDesc.indexOf(query) !== -1 || cardKeywords.indexOf(query) !== -1 || cardCat.indexOf(query) !== -1);

                if (matchesCat && matchesSearch) {
                    card.style.display = 'flex';
                    visibleCount++;
                } else {
                    card.style.display = 'none';
                }
            });

            const countVisibleEl = document.getElementById('featuresCountVisible');
            if (countVisibleEl) {
                countVisibleEl.textContent = visibleCount;
            }

            const activeFilterBadge = document.getElementById('activeFilterBadge');
            const activeFilterText = document.getElementById('activeFilterText');
            if (activeFilterBadge && activeFilterText) {
                if (currentCategory !== 'all' || query.length > 0) {
                    activeFilterBadge.style.display = 'inline-flex';
                    activeFilterText.textContent = (currentCategory !== 'all' ? currentCategory.replace('_', ' ').toUpperCase() : '') + (query ? ' ("' + query + '")' : '');
                } else {
                    activeFilterBadge.style.display = 'none';
                }
            }

            const noFeaturesMsg = document.getElementById('noFeaturesFoundMessage');
            const featuresGrid = document.getElementById('allFeaturesGrid');
            if (noFeaturesMsg && featuresGrid) {
                if (visibleCount === 0) {
                    noFeaturesMsg.style.display = 'block';
                    featuresGrid.style.display = 'none';
                } else {
                    noFeaturesMsg.style.display = 'none';
                    featuresGrid.style.display = 'grid';
                }
            }
        };

        window.clearFeatureSearch = function() {
            const searchInput = document.getElementById('featureSearchInput');
            if (searchInput) {
                searchInput.value = '';
                filterSoftwareFeaturesLive();
                searchInput.focus();
            }
        };

        window.resetFeatureFilters = function() {
            currentCategory = 'all';
            const firstPill = document.querySelector('.cat-pill');
            if (firstPill) setFeatureCategoryFilter('all', firstPill);
            const searchInput = document.getElementById('featureSearchInput');
            if (searchInput) searchInput.value = '';
            filterSoftwareFeaturesLive();
        };

        // Initialize on load
        if (currentCategory !== 'all') {
            const activePill = document.querySelector('.cat-pill[data-category="' + currentCategory + '"]');
            if (activePill) setFeatureCategoryFilter(currentCategory, activePill);
        }
    })();
    </script>
</body>
</html>
