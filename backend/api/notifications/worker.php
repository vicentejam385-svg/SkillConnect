<?php
// backend/api/notifications/worker.php
// WORKER bell: updates about the logged-in worker's own work in the last 30 days.
// Nothing extra is stored: the list is read from the existing tables.
// "Read" is saved in admin_notification_reads (same table as the other bells, one row per user).
//   - Inbox messages (job offers, assignments, visit updates)
//   - A site visit date needs your answer
//   - Your reschedule request was approved / rejected
//   - The customer confirmed the job is done / reported a problem
//   - Your license expires soon / has expired
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../middleware/jwt.php';
require_once __DIR__ . '/../../config/db.php';

handleCors();
header('Content-Type: application/json');

$auth   = requireAuth();
$userId = (int)($auth['sub'] ?? 0);
if (!$userId) {
    http_response_code(401);
    echo json_encode(['success' => false, 'error' => 'Please sign in again.']);
    exit;
}

try {
    $pdo = getDB();
    $pdo->exec("SET time_zone = '+00:00'");   // TIMESTAMP columns are read as UTC; +8h = Philippine time
    $tz    = new DateTimeZone('Asia/Manila');
    $now   = new DateTime('now', $tz);
    $since = (clone $now)->modify('-30 days')->format('Y-m-d H:i:s');
    $nowS  = $now->format('Y-m-d H:i:s');
    $today = $now->format('Y-m-d');
    $items = [];
    $fmtDay = fn($d) => $d ? (new DateTime($d, $tz))->format('M j, g:i A') : '';

    $me = $pdo->prepare("SELECT type FROM users WHERE id = ?");
    $me->execute([$userId]);
    if ($me->fetchColumn() !== 'worker') {
        echo json_encode(['success' => true, 'notifications' => [], 'unread' => 0, 'server_now' => $nowS]);
        exit;
    }

    // 1. Every Inbox message (job offers, assignments, visit updates), written in plain words by the system
    $st = $pdo->prepare(
        "SELECT wi.id, wi.type, wi.title, wi.body, wi.created_at, wi.read_at, wi.response, jo.job_order_code
         FROM worker_inbox wi
         LEFT JOIN job_orders jo ON jo.id = wi.job_order_id
         WHERE wi.user_id = ? AND (wi.created_at >= ? OR wi.read_at IS NULL)"
    );
    $st->execute([$userId, $since]);
    foreach ($st as $r) {
        $type = ['job_offer' => 'w_offer', 'job_assigned' => 'w_assigned', 'site_visit' => 'w_visit', 'visit_update' => 'w_visit'][$r['type']] ?? 'w_update';
        $items[] = [
            'key' => 'w-inbox:' . $r['id'], 'type' => $type, 'at' => $r['created_at'], 'who' => '',
            'text' => $r['title'], 'subject' => '',
            'code' => $r['type'] === 'job_offer' && $r['response'] ? ($r['response'] === 'accepted' ? 'You accepted' : 'You declined') : '',
            'link' => '/worker/inbox', 'target_id' => (int)$r['id'],
            // opening the Inbox message also counts as read
            'read_hint' => !empty($r['read_at']),
        ];
    }

    // 2. Site visit date waiting for this worker's answer
    $st = $pdo->prepare(
        "SELECT s.id, s.schedule_code, s.visit_type, s.prop_at, s.start_time, jo.job_order_code, DATE_ADD(s.updated_at, INTERVAL 8 HOUR) AS upd
         FROM schedules s
         LEFT JOIN job_orders jo ON jo.id = s.job_order_id
         WHERE s.worker_user_id = ? AND s.prop_turn = 'worker' AND s.status_id = 11 AND s.start_time >= ?"
    );
    $st->execute([$userId, $today . ' 00:00:00']);
    foreach ($st as $r) $items[] = [
        'key' => 'w-visit-ask:' . $r['id'] . ':' . ($r['prop_at'] ?: $r['start_time']), 'type' => 'w_visit_answer',
        'at' => $r['prop_at'] ?: $r['upd'], 'who' => '',
        'text' => ($r['visit_type'] === 'ocular' ? 'Site inspection' : 'Site visit') . ' date needs your answer for',
        'subject' => $r['job_order_code'] ?: $r['schedule_code'], 'code' => 'Proposed: ' . $fmtDay($r['start_time']),
        'link' => '/worker/schedules', 'target_id' => (int)$r['id'],
    ];

    // 3. Reschedule request answered
    $st = $pdo->prepare(
        "SELECT rr.id, rr.status, rr.reviewed_at, rr.new_start_time, s.schedule_code, jo.job_order_code
         FROM reschedule_requests rr
         JOIN schedules s        ON s.id = rr.schedule_id
         LEFT JOIN job_orders jo ON jo.id = s.job_order_id
         WHERE rr.requested_by_user_id = ? AND rr.status IN ('approved', 'rejected') AND rr.reviewed_at >= ?"
    );
    $st->execute([$userId, $since]);
    foreach ($st as $r) {
        $ok = $r['status'] === 'approved';
        $items[] = [
            'key' => 'w-resched:' . $r['id'] . ':' . $r['status'], 'type' => $ok ? 'w_resched_ok' : 'w_resched_no',
            'at' => $r['reviewed_at'], 'who' => '',
            'text' => $ok ? 'Your new date was approved for' : 'Your new date was not approved for',
            'subject' => $r['job_order_code'] ?: $r['schedule_code'], 'code' => $ok ? $fmtDay($r['new_start_time']) : '',
            'link' => '/worker/schedules', 'target_id' => (int)$r['id'],
        ];
    }

    // 4. Customer answered the finished job
    $st = $pdo->prepare(
        "SELECT id, job_order_code, completed_at, completed_by, issue_at, issue_note
         FROM job_orders
         WHERE worker_user_id = ? AND (completed_at >= ? OR issue_at >= ?)"
    );
    $st->execute([$userId, $since, $since]);
    foreach ($st as $r) {
        if ($r['completed_at'] && $r['completed_at'] >= $since) $items[] = [
            'key' => 'w-jo-done:' . $r['id'], 'type' => 'w_job_done', 'at' => $r['completed_at'], 'who' => '',
            'text' => ($r['completed_by'] === 'customer' ? 'The customer confirmed the work is done on' : 'Job order marked complete:'),
            'subject' => $r['job_order_code'], 'code' => '',
            'link' => '/worker/job-orders', 'target_id' => (int)$r['id'],
        ];
        if ($r['issue_at'] && $r['issue_at'] >= $since && !$r['completed_at']) $items[] = [
            'key' => 'w-jo-issue:' . $r['id'] . ':' . $r['issue_at'], 'type' => 'w_job_issue', 'at' => $r['issue_at'], 'who' => '',
            'text' => 'The customer reported a problem on',
            'subject' => $r['job_order_code'], 'code' => mb_strimwidth((string)$r['issue_note'], 0, 60, '…'),
            'link' => '/worker/job-orders', 'target_id' => (int)$r['id'],
        ];
    }

    // 5. License expiring within 30 days, or already expired (latest license only)
    $st = $pdo->prepare("SELECT id, expiry_date FROM licenses WHERE user_id = ? ORDER BY expiry_date DESC LIMIT 1");
    $st->execute([$userId]);
    if ($lic = $st->fetch()) {
        $exp  = new DateTime($lic['expiry_date'] . ' 00:00:00', $tz);
        $days = (int)$now->diff($exp)->format('%r%a');
        if ($days <= 30) {
            $expired = $days < 0;
            $items[] = [
                'key' => 'w-lic:' . $lic['id'] . ':' . ($expired ? 'expired' : 'soon'), 'type' => $expired ? 'w_license_expired' : 'w_license_soon',
                // Expired: dated the expiry day, or today if that was long ago (so it stays near the top)
                'at' => $expired
                    ? (($lic['expiry_date'] . ' 00:00:00') >= $since ? $lic['expiry_date'] . ' 00:00:00' : $today . ' 00:00:00')
                    : (clone $exp)->modify('-30 days')->format('Y-m-d 00:00:00'),
                'who' => '', 'text' => $expired ? 'Your license has expired' : 'Your license expires soon',
                'subject' => '', 'code' => ($expired ? 'Expired ' : 'Expires ') . $exp->format('M j, Y') . ' · upload a new one in My profile',
                'link' => '/worker/profile', 'target_id' => (int)$lic['id'],
            ];
        }
    }

    // Newest first, at most 50
    usort($items, fn($a, $b) => strcmp((string)$b['at'], (string)$a['at']));
    $items = array_slice($items, 0, 50);

    // Which ones this worker already read
    $read = [];
    if ($items) {
        $keys = array_column($items, 'key');
        $in   = implode(',', array_fill(0, count($keys), '?'));
        $rs   = $pdo->prepare("SELECT notif_key FROM admin_notification_reads WHERE user_id = ? AND notif_key IN ($in)");
        $rs->execute(array_merge([$userId], $keys));
        $read = array_flip($rs->fetchAll(PDO::FETCH_COLUMN));
    }
    $unread = 0;
    foreach ($items as &$it) {
        $it['read'] = isset($read[$it['key']]) || !empty($it['read_hint']);
        unset($it['read_hint']);
        if (!$it['read']) $unread++;
    }
    unset($it);

    echo json_encode(['success' => true, 'notifications' => $items, 'unread' => $unread, 'server_now' => $nowS]);
} catch (PDOException $e) {
    error_log('[SkillConnect] notifications/worker: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'Could not load notifications.']);
}