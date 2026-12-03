<?php
// ──────────────────────────────────────────────
// ProfileVault — Real-Time Live Chat & Support REST API
// Supports: Web Landing LiveChat Widget, Desktop Client, Admin Support Inbox & SSE Sync
// ──────────────────────────────────────────────

require_once __DIR__ . '/../helpers.php';

sendJsonHeader();
$db = Database::getConnection();
ensureDatabaseTablesExist();
$user = getAuthenticatedUser(); // Optional for public/guest chat widget, required for admin
$action = $_GET['action'] ?? $_POST['action'] ?? '';
$rawBody = file_get_contents('php://input');
$input = json_decode($rawBody, true) ?? $_POST;

try {
    switch ($action) {

        // ── 1. Get Public Live Chat Widget Settings ──
        case 'get-settings':
        case 'settings':
            try {
                $settingsStmt = $db->query("SELECT `key`, `value` FROM support_settings");
                $settingsRows = $settingsStmt->fetchAll(PDO::FETCH_KEY_PAIR);
                respondJson([
                    'success' => true,
                    'data' => [
                        'support_enabled' => ($settingsRows['support_enabled'] ?? 'true') === 'true',
                        'support_hours' => $settingsRows['support_hours'] ?? '24/7 Live Agent Support',
                        'widget_title' => $settingsRows['livechat_widget_title'] ?? 'ProfileVault Live Support',
                        'welcome_message' => $settingsRows['livechat_welcome_message'] ?? 'Hello! 👋 How can we help you today with your browser profiles, proxies, or subscriptions?',
                        'auto_reply_enabled' => ($settingsRows['auto_reply_enabled'] ?? 'true') === 'true',
                        'auto_reply_message' => $settingsRows['auto_reply_message'] ?? 'Thank you for reaching out! A technical support engineer has been notified.'
                    ]
                ]);
            } catch (Throwable $e) {
                respondJson(['success' => true, 'data' => ['support_enabled' => true, 'widget_title' => 'ProfileVault Live Support']]);
            }
            break;

        // ── 2. Get User Conversations List (Desktop App & Web) ──
        case 'user-conversations':
        case 'get-user-conversations':
            $userId = $user['id'] ?? null;
            $visitorToken = trim($_GET['visitor_token'] ?? $input['visitor_token'] ?? '');

            if (!$userId && !$visitorToken) {
                respondJson(['success' => true, 'data' => []]);
            }

            $where = [];
            $params = [];
            if ($userId) {
                $where[] = "c.user_id = ?";
                $params[] = $userId;
            } elseif ($visitorToken) {
                $where[] = "c.visitor_token = ?";
                $params[] = $visitorToken;
            }

            $whereSql = implode(' AND ', $where);
            $stmt = $db->prepare("
                SELECT 
                    c.*,
                    (SELECT message FROM support_messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) as last_message_preview,
                    (SELECT created_at FROM support_messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) as last_msg_time,
                    (SELECT COUNT(*) FROM support_messages WHERE conversation_id = c.id AND sender_type = 'agent' AND is_read = 0) as unread_count
                FROM support_conversations c
                WHERE {$whereSql}
                ORDER BY COALESCE(c.last_message_at, c.created_at) DESC
            ");
            $stmt->execute($params);
            $convs = $stmt->fetchAll();
            respondJson(['success' => true, 'data' => $convs]);
            break;

        // ── 2.1 Get Single Conversation Thread ──
        case 'conversation':
        case 'get-conversation':
            $convId = trim($_GET['id'] ?? $_GET['conversation_id'] ?? $input['id'] ?? $input['conversation_id'] ?? '');
            $visitorToken = trim($_GET['visitor_token'] ?? $input['visitor_token'] ?? '');
            $userId = $user['id'] ?? null;

            if (!$convId && !$visitorToken && !$userId) {
                respondJson(['success' => false, 'error' => 'Conversation ID required.'], 400);
            }

            $conv = null;
            if ($convId) {
                $stmt = $db->prepare("SELECT * FROM support_conversations WHERE id = ?");
                $stmt->execute([$convId]);
                $conv = $stmt->fetch();
            }

            if (!$conv && $userId) {
                $stmt = $db->prepare("SELECT * FROM support_conversations WHERE user_id = ? ORDER BY COALESCE(last_message_at, created_at) DESC LIMIT 1");
                $stmt->execute([$userId]);
                $conv = $stmt->fetch();
            }

            if (!$conv && $visitorToken) {
                $stmt = $db->prepare("SELECT * FROM support_conversations WHERE visitor_token = ? ORDER BY COALESCE(last_message_at, created_at) DESC LIMIT 1");
                $stmt->execute([$visitorToken]);
                $conv = $stmt->fetch();
            }

            if (!$conv) {
                respondJson(['success' => true, 'data' => null, 'messages' => []]);
            }

            // Mark agent messages as read
            try {
                $db->prepare("UPDATE support_messages SET is_read = 1, read_at = NOW() WHERE conversation_id = ? AND sender_type = 'agent' AND is_read = 0")->execute([$conv['id']]);
            } catch (Throwable $e) {}

            $msgStmt = $db->prepare("
                SELECT id, conversation_id, client_message_id, sender_id, sender_name, sender_type, message, message_type, status, is_read, created_at 
                FROM support_messages 
                WHERE conversation_id = ? 
                ORDER BY created_at ASC
            ");
            $msgStmt->execute([$conv['id']]);
            $messages = $msgStmt->fetchAll();

            $conv['messages'] = $messages;
            respondJson([
                'success' => true,
                'data' => $conv,
                'messages' => $messages
            ]);
            break;

        // ── 2.2 Create New Support Conversation / Ticket ──
        case 'create-conversation':
        case 'create-ticket':
            $subject = trim($input['subject'] ?? 'Live Chat Support');
            $messageText = trim($input['initialMessage'] ?? $input['message'] ?? '');
            $priority = trim($input['priority'] ?? 'normal');
            $guestName = trim($input['guest_name'] ?? $input['guestName'] ?? $user['name'] ?? 'Visitor Guest');
            $guestEmail = trim($input['guest_email'] ?? $input['guestEmail'] ?? $user['email'] ?? '');
            $visitorToken = trim($input['visitor_token'] ?? $_GET['visitor_token'] ?? '');
            $userId = $user['id'] ?? null;
            $channel = $input['channel'] ?? ($user ? 'desktop' : 'widget');

            if (!$messageText) {
                respondJson(['success' => false, 'error' => 'Initial message cannot be empty.'], 400);
            }

            if (!$userId && !$visitorToken) {
                $visitorToken = 'vis_' . bin2hex(random_bytes(12));
            }

            // Tag priority and support routing according to user plan tier
            $supportLevel = 'community';
            $supportPlanName = 'Free';
            if ($userId) {
                $subStmt = $db->prepare("SELECT s.plan_id FROM subscriptions s WHERE s.user_id = ? AND s.status = 'active' ORDER BY s.created_at DESC LIMIT 1");
                $subStmt->execute([$userId]);
                $activePlanId = $subStmt->fetchColumn() ?: 'plan_free';
                $matrix = resolvePlanFeatureMatrix($activePlanId, $user['role'] ?? 'user');
                $supportLevel = $matrix['support_level'];
                $supportPlanName = $matrix['plan_name'];

                if ($matrix['support_level'] === 'priority_24_7') {
                    $priority = 'urgent';
                } elseif ($matrix['support_level'] === 'dedicated_manager') {
                    $priority = 'vip';
                }
            }

            $convId = 'conv_' . bin2hex(random_bytes(8));
            $msgId = 'msg_' . bin2hex(random_bytes(8));

            $db->beginTransaction();

            $insConv = $db->prepare("
                INSERT INTO support_conversations (id, user_id, visitor_token, guest_name, guest_email, channel, status, priority, subject, last_message_at, created_at)
                VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, NOW(), NOW())
            ");
            $insConv->execute([
                $convId,
                $userId,
                $visitorToken,
                $guestName,
                $guestEmail,
                $channel,
                $priority,
                $subject
            ]);

            $insMsg = $db->prepare("
                INSERT INTO support_messages (id, conversation_id, sender_id, sender_name, sender_type, message, message_type, status, is_read, created_at)
                VALUES (?, ?, ?, ?, 'user', ?, 'text', 'sent', 0, NOW())
            ");
            $insMsg->execute([
                $msgId,
                $convId,
                $userId ?: $visitorToken,
                $guestName,
                $messageText
            ]);

            $db->commit();

            // Broadcast real-time SSE event for admin inbox
            publishEvent('support.message.created', [
                'conversation_id' => $convId,
                'message_id' => $msgId,
                'sender_name' => $guestName,
                'sender_email' => $guestEmail,
                'sender_type' => 'user',
                'channel' => $channel,
                'subject' => $subject,
                'message' => $messageText,
                'created_at' => date('c')
            ]);

            respondJson([
                'success' => true,
                'conversation_id' => $convId,
                'message_id' => $msgId,
                'data' => [
                    'id' => $convId,
                    'subject' => $subject,
                    'status' => 'open',
                    'priority' => $priority,
                    'created_at' => date('c'),
                    'messages' => [
                        [
                            'id' => $msgId,
                            'conversation_id' => $convId,
                            'sender_name' => $guestName,
                            'sender_type' => 'user',
                            'message' => $messageText,
                            'created_at' => date('c')
                        ]
                    ]
                ]
            ]);
            break;

        // ── 2.3 Get Active Live Chat Thread (Visitor / User) ──
        case 'active-thread':
        case 'get-active-thread':
            $visitorToken = trim($_GET['visitor_token'] ?? $input['visitor_token'] ?? '');
            $userId = $user['id'] ?? null;

            if (!$visitorToken && !$userId) {
                respondJson(['success' => true, 'data' => null, 'messages' => []]);
            }

            $conv = null;
            if ($userId) {
                $stmt = $db->prepare("
                    SELECT * FROM support_conversations 
                    WHERE user_id = ? AND status != 'closed' 
                    ORDER BY COALESCE(last_message_at, created_at) DESC LIMIT 1
                ");
                $stmt->execute([$userId]);
                $conv = $stmt->fetch();
            }

            if (!$conv && $visitorToken) {
                $stmt = $db->prepare("
                    SELECT * FROM support_conversations 
                    WHERE visitor_token = ? AND status != 'closed' 
                    ORDER BY COALESCE(last_message_at, created_at) DESC LIMIT 1
                ");
                $stmt->execute([$visitorToken]);
                $conv = $stmt->fetch();
            }

            if (!$conv) {
                respondJson(['success' => true, 'data' => null, 'messages' => []]);
            }

            $msgStmt = $db->prepare("
                SELECT id, conversation_id, client_message_id, sender_id, sender_name, sender_type, message, message_type, status, is_read, created_at 
                FROM support_messages 
                WHERE conversation_id = ? 
                ORDER BY created_at ASC
            ");
            $msgStmt->execute([$conv['id']]);
            $messages = $msgStmt->fetchAll();

            $conv['messages'] = $messages;
            respondJson([
                'success' => true,
                'data' => $conv,
                'messages' => $messages
            ]);
            break;

        // ── 3. Send Message (Guest Visitor or Authenticated User) ──
        case 'send':
        case 'send-message':
            $targetConvId = trim($input['conversation_id'] ?? $input['conversationId'] ?? $_GET['conversation_id'] ?? '');
            $visitorToken = trim($input['visitor_token'] ?? $_GET['visitor_token'] ?? '');
            $messageText = trim($input['message'] ?? $input['initialMessage'] ?? '');
            $clientMsgId = trim($input['client_message_id'] ?? $input['clientMessageId'] ?? '');
            $guestName = trim($input['name'] ?? $input['guest_name'] ?? '');
            $guestEmail = trim($input['email'] ?? $input['guest_email'] ?? '');
            $channel = $input['channel'] ?? ($user ? 'desktop' : 'widget');
            $subject = trim($input['subject'] ?? 'Live Chat Support');

            if (!$messageText) {
                respondJson(['success' => false, 'error' => 'Message text cannot be empty.'], 400);
            }

            $userId = $user['id'] ?? null;
            $senderName = $user['name'] ?? ($guestName ?: 'Guest Visitor');
            $senderEmail = $user['email'] ?? ($guestEmail ?: ($visitorToken ? "visitor-{$visitorToken}@guest.local" : 'guest@antiprofiles.com'));

            // If user is not logged in and no visitor token provided, generate one
            if (!$userId && !$visitorToken) {
                $visitorToken = 'vis_' . bin2hex(random_bytes(12));
            }

            $db->beginTransaction();

            // 1. Find specified or active conversation
            $conv = null;
            if ($targetConvId) {
                $stmt = $db->prepare("SELECT * FROM support_conversations WHERE id = ? FOR UPDATE");
                $stmt->execute([$targetConvId]);
                $conv = $stmt->fetch();
            }

            if (!$conv && $userId) {
                $stmt = $db->prepare("SELECT * FROM support_conversations WHERE user_id = ? AND status != 'closed' ORDER BY COALESCE(last_message_at, created_at) DESC LIMIT 1 FOR UPDATE");
                $stmt->execute([$userId]);
                $conv = $stmt->fetch();
            }

            if (!$conv && $visitorToken) {
                $stmt = $db->prepare("SELECT * FROM support_conversations WHERE visitor_token = ? AND status != 'closed' ORDER BY COALESCE(last_message_at, created_at) DESC LIMIT 1 FOR UPDATE");
                $stmt->execute([$visitorToken]);
                $conv = $stmt->fetch();
            }

            $isNewConversation = false;
            if (!$conv) {
                $isNewConversation = true;
                $convId = $targetConvId ?: ('conv_' . bin2hex(random_bytes(8)));

                $insertConv = $db->prepare("
                    INSERT INTO support_conversations (id, user_id, visitor_token, guest_name, guest_email, channel, status, priority, subject, last_message_at, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, 'open', 'normal', ?, NOW(), NOW())
                ");
                $insertConv->execute([
                    $convId,
                    $userId,
                    $visitorToken,
                    $guestName ?: ($user['name'] ?? 'Guest Visitor'),
                    $guestEmail ?: ($user['email'] ?? ''),
                    $channel,
                    $subject
                ]);

                $conv = [
                    'id' => $convId,
                    'user_id' => $userId,
                    'visitor_token' => $visitorToken,
                    'guest_name' => $guestName,
                    'guest_email' => $guestEmail,
                    'channel' => $channel,
                    'status' => 'open'
                ];
            } else {
                $convId = $conv['id'];
                // Update conversation activity
                $db->prepare("
                    UPDATE support_conversations 
                    SET last_message_at = NOW(), 
                        status = 'open',
                        guest_name = COALESCE(NULLIF(?, ''), guest_name),
                        guest_email = COALESCE(NULLIF(?, ''), guest_email)
                    WHERE id = ?
                ")->execute([$guestName, $guestEmail, $convId]);
            }

            // Check Idempotency via client_message_id
            if ($clientMsgId) {
                $existingStmt = $db->prepare("SELECT * FROM support_messages WHERE conversation_id = ? AND client_message_id = ?");
                $existingStmt->execute([$convId, $clientMsgId]);
                $existingMsg = $existingStmt->fetch();
                if ($existingMsg) {
                    $db->commit();
                    respondJson([
                        'success' => true,
                        'conversation_id' => $convId,
                        'visitor_token' => $visitorToken,
                        'message_id' => $existingMsg['id'],
                        'client_message_id' => $clientMsgId,
                        'status' => 'sent',
                        'created_at' => $existingMsg['created_at'],
                        'is_duplicate' => true
                    ]);
                    exit();
                }
            }

            // Insert new user message
            $msgId = 'msg_' . bin2hex(random_bytes(8));
            $msgStmt = $db->prepare("
                INSERT INTO support_messages (id, conversation_id, client_message_id, sender_id, sender_name, sender_type, message, message_type, status, is_read, created_at)
                VALUES (?, ?, ?, ?, ?, 'user', ?, 'text', 'sent', 0, NOW())
            ");
            $msgStmt->execute([
                $msgId,
                $convId,
                $clientMsgId ?: null,
                $userId ?: $visitorToken,
                $senderName,
                $messageText
            ]);

            $db->commit();

            // Safe Diagnostic Logging
            logSecurityEvent('CHAT_MESSAGE_SAVED', 'info', "Support message [{$msgId}] saved in conversation [{$convId}] from {$senderName}");

            // Broadcast real-time SSE event for admin inbox
            publishEvent('support.message.created', [
                'conversation_id' => $convId,
                'message_id' => $msgId,
                'client_message_id' => $clientMsgId,
                'sender_name' => $senderName,
                'sender_email' => $senderEmail,
                'sender_type' => 'user',
                'channel' => $channel,
                'message' => $messageText,
                'created_at' => date('c')
            ]);

            // Auto-Reply on brand new conversation if enabled in settings
            if ($isNewConversation) {
                try {
                    $autoRow = $db->query("SELECT value FROM support_settings WHERE `key` = 'auto_reply_message'")->fetch();
                    $autoEnabled = $db->query("SELECT value FROM support_settings WHERE `key` = 'auto_reply_enabled'")->fetch();
                    if ($autoEnabled && ($autoEnabled['value'] === 'true' || $autoEnabled['value'] === '1') && $autoRow && !empty($autoRow['value'])) {
                        $autoMsgId = 'msg_auto_' . bin2hex(random_bytes(8));
                        $db->prepare("
                            INSERT INTO support_messages (id, conversation_id, sender_id, sender_name, sender_type, message, message_type, status, is_read, created_at)
                            VALUES (?, ?, 'agent_system', 'Support Team', 'agent', ?, 'text', 'sent', 1, DATE_ADD(NOW(), INTERVAL 1 SECOND))
                        ")->execute([$autoMsgId, $convId, $autoRow['value']]);

                        publishEvent('support.reply.created', [
                            'conversation_id' => $convId,
                            'message_id' => $autoMsgId,
                            'sender_name' => 'Support Team',
                            'sender_type' => 'agent',
                            'message' => $autoRow['value'],
                            'created_at' => date('c')
                        ]);
                    }
                } catch (Throwable $e) {}
            }

            respondJson([
                'success' => true,
                'conversation_id' => $convId,
                'visitor_token' => $visitorToken,
                'message_id' => $msgId,
                'client_message_id' => $clientMsgId,
                'status' => 'sent',
                'created_at' => date('Y-m-d H:i:s'),
                'data' => [
                    'id' => $msgId,
                    'conversation_id' => $convId,
                    'sender_name' => $senderName,
                    'sender_type' => 'user',
                    'message' => $messageText,
                    'status' => 'sent',
                    'created_at' => date('c')
                ]
            ]);
            break;

        // ── 3.1 Mark Conversation Messages as Read ──
        case 'mark-read':
        case 'mark-as-read':
            $convId = trim($input['conversation_id'] ?? $input['conversationId'] ?? $_GET['conversation_id'] ?? '');
            if (!$convId) {
                respondJson(['success' => false, 'error' => 'Conversation ID required.'], 400);
            }
            $readerType = ($user && in_array($user['role'], ['admin', 'super_admin'])) ? 'agent' : 'user';
            $targetSenderType = ($readerType === 'agent') ? 'user' : 'agent';
            $db->prepare("UPDATE support_messages SET is_read = 1, read_at = NOW() WHERE conversation_id = ? AND sender_type = ? AND is_read = 0")->execute([$convId, $targetSenderType]);
            respondJson(['success' => true]);
            break;

        // ── 4. Get Conversation Messages History ──
        case 'messages':
        case 'get-messages':
            $convId = trim($_GET['conversation_id'] ?? $input['conversation_id'] ?? '');
            $visitorToken = trim($_GET['visitor_token'] ?? $input['visitor_token'] ?? '');

            if (!$convId && !$visitorToken && !$user) {
                respondJson(['success' => false, 'error' => 'Conversation or visitor identification required.'], 400);
            }

            if (!$convId) {
                if ($user) {
                    $stmt = $db->prepare("SELECT id FROM support_conversations WHERE user_id = ? ORDER BY COALESCE(last_message_at, created_at) DESC LIMIT 1");
                    $stmt->execute([$user['id']]);
                    $c = $stmt->fetch();
                    $convId = $c['id'] ?? null;
                } elseif ($visitorToken) {
                    $stmt = $db->prepare("SELECT id FROM support_conversations WHERE visitor_token = ? ORDER BY COALESCE(last_message_at, created_at) DESC LIMIT 1");
                    $stmt->execute([$visitorToken]);
                    $c = $stmt->fetch();
                    $convId = $c['id'] ?? null;
                }
            }

            if (!$convId) {
                respondJson(['success' => true, 'data' => []]);
            }

            // Fetch messages
            $msgStmt = $db->prepare("
                SELECT id, conversation_id, client_message_id, sender_id, sender_name, sender_type, message, message_type, status, is_read, created_at
                FROM support_messages 
                WHERE conversation_id = ? 
                ORDER BY created_at ASC
            ");
            $msgStmt->execute([$convId]);
            $messages = $msgStmt->fetchAll();

            respondJson(['success' => true, 'conversation_id' => $convId, 'data' => $messages]);
            break;

        // ── 5. Admin: Get All Conversations ──
        case 'admin-conversations':
            requireAdmin();
            $status = $_GET['status'] ?? 'all';
            $search = trim($_GET['search'] ?? '');

            $where = [];
            $params = [];

            if ($status !== 'all') {
                $where[] = "c.status = ?";
                $params[] = $status;
            }

            if ($search) {
                $where[] = "(u.name LIKE ? OR u.email LIKE ? OR c.guest_name LIKE ? OR c.guest_email LIKE ? OR c.id LIKE ? OR c.subject LIKE ?)";
                $q = "%{$search}%";
                $params[] = $q; $params[] = $q; $params[] = $q; $params[] = $q; $params[] = $q; $params[] = $q;
            }

            $whereSql = !empty($where) ? "WHERE " . implode(" AND ", $where) : "";

            $stmt = $db->prepare("
                SELECT 
                    c.*,
                    COALESCE(u.name, c.guest_name, 'Visitor Guest') as display_name,
                    COALESCE(u.email, c.guest_email, 'No Email Provided') as display_email,
                    COALESCE((SELECT p.name FROM subscriptions s JOIN pricing_plans p ON s.plan_id = p.id WHERE s.user_id = c.user_id ORDER BY s.created_at DESC LIMIT 1), 'Free / Guest') as plan_name,
                    (SELECT name FROM users WHERE id = c.assigned_agent_id) as assigned_agent_name,
                    (SELECT message FROM support_messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) as last_message_preview,
                    (SELECT created_at FROM support_messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) as last_msg_time,
                    (SELECT COUNT(*) FROM support_messages WHERE conversation_id = c.id AND sender_type = 'user' AND is_read = 0) as unread_count
                FROM support_conversations c
                LEFT JOIN users u ON c.user_id = u.id
                {$whereSql}
                ORDER BY COALESCE(c.last_message_at, c.created_at) DESC
            ");
            $stmt->execute($params);
            respondJson(['success' => true, 'data' => $stmt->fetchAll()]);
            break;

        // ── 6. Admin: Get Single Conversation Thread & Mark Read ──
        case 'admin-thread':
        case 'admin-get-thread':
            requireAdmin();
            $convId = trim($_GET['conversation_id'] ?? $input['conversation_id'] ?? '');
            if (!$convId) respondJson(['success' => false, 'error' => 'Conversation ID is required.'], 400);

            $convStmt = $db->prepare("
                SELECT 
                    c.*,
                    COALESCE(u.name, c.guest_name, 'Visitor Guest') as display_name,
                    COALESCE(u.email, c.guest_email, 'No Email Provided') as display_email,
                    COALESCE(u.account_status, 'active') as user_status,
                    u.role as user_role,
                    COALESCE((SELECT p.name FROM subscriptions s JOIN pricing_plans p ON s.plan_id = p.id WHERE s.user_id = c.user_id ORDER BY s.created_at DESC LIMIT 1), 'Free Plan') as plan_name,
                    COALESCE((SELECT COUNT(*) FROM profiles WHERE user_id = c.user_id), 0) as profile_count
                FROM support_conversations c
                LEFT JOIN users u ON c.user_id = u.id
                WHERE c.id = ?
            ");
            $convStmt->execute([$convId]);
            $conv = $convStmt->fetch();

            if (!$conv) respondJson(['success' => false, 'error' => 'Conversation not found.'], 404);

            // Mark user messages as read
            $db->prepare("UPDATE support_messages SET is_read = 1, read_at = NOW() WHERE conversation_id = ? AND sender_type = 'user' AND is_read = 0")->execute([$convId]);

            // Get messages
            $msgStmt = $db->prepare("SELECT * FROM support_messages WHERE conversation_id = ? ORDER BY created_at ASC");
            $msgStmt->execute([$convId]);
            $messages = $msgStmt->fetchAll();

            // Get internal staff notes safely
            $notes = [];
            try {
                $noteStmt = $db->prepare("SELECT * FROM support_internal_notes WHERE conversation_id = ? ORDER BY created_at ASC");
                $noteStmt->execute([$convId]);
                $notes = $noteStmt->fetchAll();
            } catch (Throwable $e) {}

            respondJson([
                'success' => true,
                'conversation' => $conv,
                'messages' => $messages,
                'internal_notes' => $notes
            ]);
            break;

        // ── 7. Admin: Send Reply Message ──
        case 'admin-reply':
        case 'admin-send-reply':
            $adminUser = requireAdmin();
            $convId = trim($input['conversation_id'] ?? $_GET['conversation_id'] ?? '');
            $messageText = trim($input['message'] ?? $input['reply'] ?? '');

            if (!$convId || !$messageText) {
                respondJson(['success' => false, 'error' => 'Conversation ID and message are required.'], 400);
            }

            // Verify conversation exists
            $stmt = $db->prepare("SELECT * FROM support_conversations WHERE id = ?");
            $stmt->execute([$convId]);
            $conv = $stmt->fetch();
            if (!$conv) respondJson(['success' => false, 'error' => 'Conversation thread not found.'], 404);

            $msgId = 'msg_' . bin2hex(random_bytes(8));
            $adminName = $adminUser['name'] ?? 'Support Team';
            $adminId = $adminUser['id'] ?? 'admin_default';

            $db->beginTransaction();

            // Insert agent reply
            $db->prepare("
                INSERT INTO support_messages (id, conversation_id, sender_id, sender_name, sender_type, message, message_type, status, is_read, created_at)
                VALUES (?, ?, ?, ?, 'agent', ?, 'text', 'sent', 1, NOW())
            ")->execute([
                $msgId,
                $convId,
                $adminId,
                $adminName,
                $messageText
            ]);

            // Update conversation state
            $db->prepare("
                UPDATE support_conversations 
                SET last_message_at = NOW(), 
                    status = 'waiting_user',
                    assigned_agent_id = ?
                WHERE id = ?
            ")->execute([$adminId, $convId]);

            $db->commit();

            logSecurityEvent('CHAT_ADMIN_REPLY_SENT', 'info', "Admin reply [{$msgId}] delivered to conversation [{$convId}]");

            // Broadcast real-time reply via SSE
            publishEvent('support.reply.created', [
                'conversation_id' => $convId,
                'message_id' => $msgId,
                'sender_id' => $adminId,
                'sender_name' => $adminName,
                'sender_type' => 'agent',
                'message' => $messageText,
                'visitor_token' => $conv['visitor_token'] ?? null,
                'user_id' => $conv['user_id'] ?? null,
                'created_at' => date('c')
            ]);

            respondJson([
                'success' => true,
                'message_id' => $msgId,
                'sender_name' => $adminName,
                'status' => 'sent',
                'created_at' => date('Y-m-d H:i:s')
            ]);
            break;

        // ── 8. Admin: Close / Resolve Conversation ──
        case 'admin-close':
        case 'admin-close-conversation':
            requireAdmin();
            $convId = trim($input['conversation_id'] ?? $_GET['conversation_id'] ?? '');
            if (!$convId) respondJson(['success' => false, 'error' => 'Conversation ID required.'], 400);

            $db->prepare("UPDATE support_conversations SET status = 'closed', closed_at = NOW(), last_message_at = NOW() WHERE id = ?")->execute([$convId]);

            publishEvent('support.conversation.closed', ['conversation_id' => $convId]);

            respondJson(['success' => true, 'message' => 'Conversation marked as closed.']);
            break;

        // ── 9. Admin: Add Internal Staff Note ──
        case 'admin-add-internal-note':
            $adminUser = requireAdmin();
            $convId = trim($input['conversation_id'] ?? $_GET['conversation_id'] ?? '');
            $note = trim($input['note'] ?? '');
            if (!$convId || !$note) {
                respondJson(['success' => false, 'error' => 'Conversation ID and note are required.'], 400);
            }

            $noteId = 'note_' . bin2hex(random_bytes(8));
            $db->prepare("
                INSERT INTO support_internal_notes (id, conversation_id, agent_id, agent_name, note, created_at)
                VALUES (?, ?, ?, ?, ?, NOW())
            ")->execute([$noteId, $convId, $adminUser['id'], $adminUser['name'], $note]);

            respondJson(['success' => true, 'note_id' => $noteId]);
            break;

        // ── 10. Admin: Save Support System Settings ──
        case 'admin-save-settings':
            requireAdmin();
            $fields = ['support_enabled', 'support_hours', 'auto_reply_enabled', 'auto_reply_message', 'livechat_widget_title', 'livechat_welcome_message'];
            foreach ($fields as $f) {
                if (isset($input[$f])) {
                    $val = is_bool($input[$f]) ? ($input[$f] ? 'true' : 'false') : (string)$input[$f];
                    $db->prepare("INSERT INTO support_settings (`key`, `value`) VALUES (?, ?) ON DUPLICATE KEY UPDATE `value` = ?")->execute([$f, $val, $val]);
                }
            }
            respondJson(['success' => true, 'message' => 'Support settings updated successfully.']);
            break;

        // ── 11. Website Contact Form Message Dispatcher ──
        case 'contact-message':
        case 'send-contact-message':
            $name = trim($input['name'] ?? '');
            $email = trim($input['email'] ?? '');
            $subject = trim($input['subject'] ?? 'Website Inquiry');
            $message = trim($input['message'] ?? $input['messageBody'] ?? '');

            // Validate Captcha
            $captchaToken = $input['captcha_token'] ?? $input['captchaToken'] ?? $_POST['captcha_token'] ?? null;
            $cRes = verifyCaptchaTokenPhp($captchaToken, 'contact');
            if (!$cRes['success']) {
                respondJson(['success' => false, 'error' => $cRes['error'] ?? 'Captcha verification failed.'], 400);
            }

            if (!$name || !$email || !$message) {
                respondJson(['success' => false, 'error' => 'Please provide your name, a valid email address, and your message.'], 400);
            }

            if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
                respondJson(['success' => false, 'error' => 'Please enter a valid email address.'], 400);
            }

            // 1. Dispatch Email to info@antiprofiles.com
            $targetInbox = 'info@antiprofiles.com';
            $emailResult = sendContactFormNotificationPhp($name, $email, $subject, $message, $targetInbox);
            try {
                sendTelegramAdminAlert('support', '🎫 New Website Contact / Support Inquiry', [
                    'From' => "{$name} ({$email})",
                    'Subject' => $subject,
                    'Preview' => substr($message, 0, 140)
                ]);
            } catch (Throwable $e) {}

            // 2. Also register in Support Conversation & Messages for Admin Inbox tracking
            try {
                $convId = 'conv_cf_' . bin2hex(random_bytes(6));
                $msgId = 'msg_cf_' . bin2hex(random_bytes(8));
                $visitorToken = 'cf_' . md5(strtolower($email));

                $insConv = $db->prepare("
                    INSERT INTO support_conversations (id, visitor_token, visitor_name, visitor_email, channel, status, unread_count, last_message_text, last_message_at, created_at)
                    VALUES (?, ?, ?, ?, 'contact_form', 'open', 1, ?, NOW(), NOW())
                    ON DUPLICATE KEY UPDATE 
                        last_message_text = VALUES(last_message_text),
                        last_message_at = NOW(),
                        unread_count = unread_count + 1,
                        status = 'open'
                ");
                $insConv->execute([$convId, $visitorToken, $name, $email, substr($message, 0, 200)]);

                // Fetch conversation ID if duplicate key updated
                $cStmt = $db->prepare("SELECT id FROM support_conversations WHERE visitor_token = ? LIMIT 1");
                $cStmt->execute([$visitorToken]);
                $existingConvId = $cStmt->fetchColumn() ?: $convId;

                $insMsg = $db->prepare("
                    INSERT INTO support_messages (id, conversation_id, sender_type, sender_name, message, channel, created_at)
                    VALUES (?, ?, 'user', ?, ?, 'contact_form', NOW())
                ");
                $insMsg->execute([$msgId, $existingConvId, $name, $message]);
            } catch (Throwable $dbEx) {
                error_log("[AntiProfiles Contact Message Log Error] " . $dbEx->getMessage());
            }

            respondJson([
                'success' => true,
                'emailSent' => $emailResult['success'],
                'message' => 'Thank you for contacting us! Your message has been sent to info@antiprofiles.com and our team will get back to you shortly.'
            ]);
            break;

        default:
            respondJson(['success' => false, 'error' => 'Invalid support action: ' . htmlspecialchars($action)], 404);
    }
} catch (Throwable $e) {
    if ($db && $db->inTransaction()) {
        $db->rollBack();
    }
    logSecurityEvent('CHAT_MESSAGE_SAVE_FAILED', 'warning', 'Chat API Exception: ' . $e->getMessage());
    respondJson(['success' => false, 'error' => 'Chat server error: ' . $e->getMessage()], 500);
}
