<?php
// backend/api/notifications/list.php
// ADMIN bell: what happened in the last 30 days that the admin should know about.
//   - New inquiry from the website
//   - Customer answered the inquiry email (Yes, proceed / No, cancel)
//   - Worker accepted a job offer
//   - Worker marked a job order finished
//   - Nobody accepted a job offer within 24 hours
//   - Site visit: worker checked in / visit missed (no check-in by the end time) / customer says the worker didn't come
//   - Customer signed the contract of a Won inquiry (job order created)
// Nothing extra is stored: the list is read from inquiries / job_orders. Only "read" is saved.
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../middleware/jwt.php';
require_once __DIR__ . '/../../config/db.php';

handleCors();
header('Content-Type: application/json');

$auth = requireAuth();
if (!isAdminUser($auth)) {
    http_response_code(403);
    echo json_encode(['success' => false, 'error' => 'Only admins can see notifications.']);
    exit;
}
$userId = (int)($auth['sub'] ?? 0);

try {
    $pdo = getDB();
    $pdo->exec("SET time_zone = '+00:00'");   // created_at (TIMESTAMP) is read as UTC; +8h = Philippine time
    $tz    = new DateTimeZone('Asia/Manila');
    $now   = new DateTime('now', $tz);
    $since = (clone $now)->modify('-30 days')->format('Y-m-d H:i:s');
    $nowS  = $now->format('Y-m-d H:i:s');
    $items = [];

    // 1. New inquiries from the website
    $st = $pdo->prepare(
        "SELECT id, inquiry_code, TRIM(CONCAT(first_name, ' ', last_name)) AS who, reason,
                DATE_ADD(created_at, INTERVAL 8 HOUR) AS at
         FROM inquiries
         WHERE source = 'online' AND DATE_ADD(created_at, INTERVAL 8 HOUR) >= ?"
    );
    $st->execute([$since]);
    foreach ($st as $r) $items[] = [
        'key' => 'inq-new:' . $r['id'], 'type' => 'inquiry_new', 'at' => $r['at'],
        'who' => $r['who'], 'text' => 'sent a new inquiry for', 'subject' => $r['reason'] ?: 'Inquiry',
        'code' => $r['inquiry_code'], 'link' => '/admin/inquiries', 'target_id' => (int)$r['id'],
    ];

    // 2. Customer answered the inquiry email
    $st = $pdo->prepare(
        "SELECT id, inquiry_code, TRIM(CONCAT(first_name, ' ', last_name)) AS who, customer_answer, customer_answer_at AS at
         FROM inquiries
         WHERE customer_answer IS NOT NULL AND customer_answer_at >= ?"
    );
    $st->execute([$since]);
    foreach ($st as $r) $items[] = [
        'key' => 'inq-ans:' . $r['id'] . ':' . $r['customer_answer'], 'type' => $r['customer_answer'] === 'proceed' ? 'inquiry_proceed' : 'inquiry_cancel',
        'at' => $r['at'], 'who' => $r['who'],
        'text' => $r['customer_answer'] === 'proceed' ? 'wants to proceed with' : 'cancelled',
        'subject' => $r['inquiry_code'], 'code' => $r['inquiry_code'], 'link' => '/admin/inquiries', 'target_id' => (int)$r['id'],
    ];

    // 3. Worker accepted a job offer   4. Worker marked a job finished
    $st = $pdo->prepare(
        "SELECT jo.id, jo.job_order_code, jo.accepted_at, jo.assigned_by, jo.finished_at,
                TRIM(CONCAT(w.first_name, ' ', w.last_name)) AS worker
         FROM job_orders jo
         LEFT JOIN users w ON w.id = jo.worker_user_id
         WHERE (jo.assigned_by = 'worker' AND jo.accepted_at >= ?) OR jo.finished_at >= ?"
    );
    $st->execute([$since, $since]);
    foreach ($st as $r) {
        if ($r['assigned_by'] === 'worker' && $r['accepted_at'] && $r['accepted_at'] >= $since) $items[] = [
            'key' => 'jo-acc:' . $r['id'] . ':' . $r['accepted_at'], 'type' => 'job_accepted', 'at' => $r['accepted_at'],
            'who' => $r['worker'] ?: 'A worker', 'text' => 'accepted', 'subject' => $r['job_order_code'],
            'code' => $r['job_order_code'], 'link' => '/admin/job-orders', 'target_id' => (int)$r['id'],
        ];
        if ($r['finished_at'] && $r['finished_at'] >= $since) $items[] = [
            'key' => 'jo-fin:' . $r['id'] . ':' . $r['finished_at'], 'type' => 'job_finished', 'at' => $r['finished_at'],
            'who' => $r['worker'] ?: 'The worker', 'text' => 'marked as finished', 'subject' => $r['job_order_code'],
            'code' => $r['job_order_code'], 'link' => '/admin/job-orders', 'target_id' => (int)$r['id'],
        ];
    }

    // 5. Nobody accepted within 24 hours (still Under Review, no worker)
    $st = $pdo->prepare(
        "SELECT id, job_order_code, offered_at, DATE_ADD(offered_at, INTERVAL 24 HOUR) AS at
         FROM job_orders
         WHERE worker_user_id IS NULL AND status_id = 20 AND offered_at IS NOT NULL
           AND DATE_ADD(offered_at, INTERVAL 24 HOUR) <= ? AND DATE_ADD(offered_at, INTERVAL 24 HOUR) >= ?"
    );
    $st->execute([$nowS, $since]);
    foreach ($st as $r) $items[] = [
        'key' => 'jo-exp:' . $r['id'] . ':' . $r['offered_at'], 'type' => 'job_no_taker', 'at' => $r['at'],
        'who' => '', 'text' => 'No worker accepted', 'subject' => $r['job_order_code'],
        'code' => $r['job_order_code'], 'link' => '/admin/job-orders', 'target_id' => (int)$r['id'],
    ];

    // 6. Site visits: worker checked in, visit missed, customer says the worker didn't come
    $st = $pdo->prepare(
        "SELECT sc.id, sc.schedule_code, sc.visit_type, sc.end_time, sc.checkin_at, sc.customer_answer, sc.customer_answer_at,
                jo.job_order_code, TRIM(CONCAT(w.first_name, ' ', w.last_name)) AS worker,
                TRIM(CONCAT(c.first_name, ' ', c.last_name)) AS client
         FROM schedules sc
         LEFT JOIN job_orders jo ON jo.id = sc.job_order_id
         LEFT JOIN users w ON w.id = sc.worker_user_id
         LEFT JOIN users c ON c.id = COALESCE(sc.client_user_id, jo.client_user_id)
         WHERE sc.end_time >= ? AND sc.end_time <= ? AND sc.prop_turn IS NULL AND sc.status_id IN (12, 13, 14)"
    );
    $st->execute([$since, (clone $now)->modify('+1 day')->format('Y-m-d H:i:s')]);
    foreach ($st as $r) {
        $what = $r['visit_type'] === 'ocular' ? 'ocular visit' : ($r['visit_type'] === 'progress' ? 'progress visit' : 'site visit');
        $base = ['code' => $r['schedule_code'], 'link' => '/admin/scheduling', 'target_id' => (int)$r['id'],
                 'subject' => $r['job_order_code'] ?: $r['schedule_code']];
        if ($r['checkin_at']) {
            $items[] = $base + ['key' => 'sv-in:' . $r['id'] . ':' . $r['checkin_at'], 'type' => 'visit_checkin', 'at' => $r['checkin_at'],
                'who' => $r['worker'] ?: 'The worker', 'text' => 'checked in at the ' . $what . ' for'];
        } elseif ($r['end_time'] <= $nowS) {
            $items[] = $base + ['key' => 'sv-miss:' . $r['id'] . ':' . $r['end_time'], 'type' => 'visit_missed', 'at' => $r['end_time'],
                'who' => $r['worker'] ?: 'The worker', 'text' => 'did not check in at the ' . $what . ' for'];
        }
        if ($r['customer_answer'] === 'no') {
            $items[] = $base + ['key' => 'sv-no:' . $r['id'], 'type' => 'visit_denied', 'at' => $r['customer_answer_at'],
                'who' => $r['client'] ?: 'The customer', 'text' => 'says the worker did not come to the ' . $what . ' for'];
        }
    }

    // 7. Customer signed the contract of a Won inquiry (the job order was created)
    $st = $pdo->prepare(
        "SELECT i.id, i.inquiry_code, TRIM(CONCAT(i.first_name, ' ', i.last_name)) AS who, i.signed_at AS at,
                (SELECT jo.id FROM job_orders jo WHERE jo.inquiry_id = i.id LIMIT 1) AS jo_id,
                (SELECT jo.job_order_code FROM job_orders jo WHERE jo.inquiry_id = i.id LIMIT 1) AS jo_code
         FROM inquiries i
         WHERE i.signed_at IS NOT NULL AND i.signed_at >= ?"
    );
    $st->execute([$since]);
    foreach ($st as $r) $items[] = [
        'key' => 'inq-signed:' . $r['id'] . ':' . $r['at'], 'type' => 'contract_signed', 'at' => $r['at'],
        'who' => $r['who'], 'text' => 'signed the contract for', 'subject' => $r['inquiry_code'],
        'code' => $r['jo_code'] ? $r['jo_code'] . ' created' : $r['inquiry_code'],
        'link' => '/admin/job-orders', 'target_id' => $r['jo_id'] ? (int)$r['jo_id'] : null,
    ];

    // Newest first, at most 50
    usort($items, fn($a, $b) => strcmp((string)$b['at'], (string)$a['at']));
    $items = array_slice($items, 0, 50);

    // Which ones this admin already read
    $read = [];
    if ($items) {
        $keys = array_column($items, 'key');
        $in   = implode(',', array_fill(0, count($keys), '?'));
        $rs   = $pdo->prepare("SELECT notif_key FROM admin_notification_reads WHERE user_id = ? AND notif_key IN ($in)");
        $rs->execute(array_merge([$userId], $keys));
        $read = array_flip($rs->fetchAll(PDO::FETCH_COLUMN));
    }
    $unread = 0;
    foreach ($items as &$it) { $it['read'] = isset($read[$it['key']]); if (!$it['read']) $unread++; }
    unset($it);

    echo json_encode(['success' => true, 'notifications' => $items, 'unread' => $unread, 'server_now' => $nowS]);
} catch (PDOException $e) {
    error_log('[SkillConnect] notifications/list: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'Could not load notifications.']);
}