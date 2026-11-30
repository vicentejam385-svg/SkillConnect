<?php
// backend/api/notifications/customer.php
// CUSTOMER bell: updates about the logged-in customer's own inquiries, job orders and site visits
// in the last 30 days. Nothing extra is stored: the list is read from the existing tables.
// "Read" is saved in admin_notification_reads (same table as the admin bell, one row per user).
//   - Inquiry accepted (Won) / closed (Lost)
//   - A worker was assigned to the job order
//   - Work started / new progress photo
//   - Worker finished -> please confirm
//   - Site visit: a date needs your answer / visit is confirmed
//   - Job order completed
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
    $items = [];
    $fmtDay = fn($d) => $d ? (new DateTime($d, $tz))->format('M j, g:i A') : '';

    // Make sure this is a client account
    $me = $pdo->prepare("SELECT type FROM users WHERE id = ?");
    $me->execute([$userId]);
    if ($me->fetchColumn() !== 'client') {
        echo json_encode(['success' => true, 'notifications' => [], 'unread' => 0, 'server_now' => $nowS]);
        exit;
    }

    // 1. Inquiry accepted / closed (status 9 = Won, 10 = Lost)
    $st = $pdo->prepare(
        "SELECT id, inquiry_code, reason, status_id, DATE_ADD(updated_at, INTERVAL 8 HOUR) AS at
         FROM inquiries
         WHERE user_id = ? AND status_id IN (9, 10) AND DATE_ADD(updated_at, INTERVAL 8 HOUR) >= ?"
    );
    $st->execute([$userId, $since]);
    foreach ($st as $r) {
        $won = (int)$r['status_id'] === 9;
        $items[] = [
            'key' => 'c-inq:' . $r['id'] . ':' . $r['status_id'], 'type' => $won ? 'c_inquiry_won' : 'c_inquiry_lost',
            'at' => $r['at'], 'who' => '',
            'text' => $won ? 'Your inquiry was accepted:' : 'Your inquiry was closed:',
            'subject' => $r['inquiry_code'], 'code' => $r['reason'] ?: '',
            'link' => '/customer/inquiries', 'target_id' => (int)$r['id'],
        ];
    }

    // 2-5. Job order updates
    $st = $pdo->prepare(
        "SELECT jo.id, jo.job_order_code, jo.accepted_at, jo.started_at, jo.finished_at, jo.completed_at, jo.status_id,
                TRIM(CONCAT(w.first_name, ' ', w.last_name)) AS worker,
                COALESCE(i.reason, '') AS service
         FROM job_orders jo
         LEFT JOIN users w     ON w.id = jo.worker_user_id
         LEFT JOIN inquiries i ON i.id = jo.inquiry_id
         WHERE jo.client_user_id = ?
           AND (jo.accepted_at >= ? OR jo.started_at >= ? OR jo.finished_at >= ? OR jo.completed_at >= ?)"
    );
    $st->execute([$userId, $since, $since, $since, $since]);
    foreach ($st as $r) {
        $base = ['code' => $r['service'], 'link' => '/customer/job-orders', 'target_id' => (int)$r['id'], 'subject' => $r['job_order_code']];
        if ($r['accepted_at'] && $r['accepted_at'] >= $since && $r['worker']) $items[] = $base + [
            'key' => 'c-jo-wrk:' . $r['id'] . ':' . $r['accepted_at'], 'type' => 'c_job_assigned', 'at' => $r['accepted_at'],
            'who' => $r['worker'], 'text' => 'was assigned to',
        ];
        if ($r['started_at'] && $r['started_at'] >= $since) $items[] = $base + [
            'key' => 'c-jo-start:' . $r['id'], 'type' => 'c_job_started', 'at' => $r['started_at'],
            'who' => '', 'text' => 'Work has started on',
        ];
        // Finished by the worker and still waiting for the customer's answer
        if ($r['finished_at'] && $r['finished_at'] >= $since && !$r['completed_at']) $items[] = $base + [
            'key' => 'c-jo-fin:' . $r['id'] . ':' . $r['finished_at'], 'type' => 'c_job_finished', 'at' => $r['finished_at'],
            'who' => '', 'text' => 'Please confirm the work is done on',
        ];
        if ($r['completed_at'] && $r['completed_at'] >= $since) $items[] = $base + [
            'key' => 'c-jo-done:' . $r['id'], 'type' => 'c_job_complete', 'at' => $r['completed_at'],
            'who' => '', 'text' => 'Job order completed:',
        ];
    }

    // New progress photos (one notification per job order and day)
    $st = $pdo->prepare(
        "SELECT p.job_order_id, jo.job_order_code, p.upload_date, COUNT(*) AS n,
                MAX(DATE_ADD(p.created_at, INTERVAL 8 HOUR)) AS at
         FROM job_order_progress_photos p
         JOIN job_orders jo ON jo.id = p.job_order_id
         WHERE jo.client_user_id = ? AND DATE_ADD(p.created_at, INTERVAL 8 HOUR) >= ?
         GROUP BY p.job_order_id, jo.job_order_code, p.upload_date"
    );
    $st->execute([$userId, $since]);
    foreach ($st as $r) $items[] = [
        'key' => 'c-photo:' . $r['job_order_id'] . ':' . $r['upload_date'], 'type' => 'c_job_photo', 'at' => $r['at'],
        'who' => '', 'text' => ((int)$r['n'] > 1 ? $r['n'] . ' new progress photos on' : 'New progress photo on'),
        'subject' => $r['job_order_code'], 'code' => '',
        'link' => '/customer/job-orders', 'target_id' => (int)$r['job_order_id'],
    ];

    // Site visits: a proposed date waiting for the customer, or a confirmed visit (status 12 = Scheduled)
    $st = $pdo->prepare(
        "SELECT s.id, s.schedule_code, s.job_order_id, s.visit_type, s.prop_turn, s.prop_at, s.start_time, s.status_id,
                jo.job_order_code, DATE_ADD(s.updated_at, INTERVAL 8 HOUR) AS upd
         FROM schedules s
         LEFT JOIN job_orders jo ON jo.id = s.job_order_id
         WHERE s.client_user_id = ? AND s.status_id IN (11, 12) AND s.start_time >= ?"
    );
    $st->execute([$userId, $now->format('Y-m-d 00:00:00')]);
    foreach ($st as $r) {
        $what = $r['visit_type'] === 'ocular' ? 'Site inspection' : 'Site visit';
        $base = ['link' => '/customer/job-orders', 'target_id' => (int)($r['job_order_id'] ?? 0),
                 'subject' => $r['job_order_code'] ?: $r['schedule_code'], 'who' => ''];
        if ($r['prop_turn'] === 'customer') {
            $items[] = $base + [
                'key' => 'c-visit-ask:' . $r['id'] . ':' . ($r['prop_at'] ?: $r['start_time']), 'type' => 'c_visit_answer',
                'at' => $r['prop_at'] ?: $r['upd'], 'text' => $what . ' date needs your answer for',
                'code' => 'Proposed: ' . $fmtDay($r['start_time']),
            ];
        } elseif ((int)$r['status_id'] === 12 && $r['upd'] >= $since) {
            $items[] = $base + [
                'key' => 'c-visit-ok:' . $r['id'] . ':' . $r['start_time'], 'type' => 'c_visit_set',
                'at' => $r['upd'], 'text' => $what . ' confirmed for',
                'code' => $fmtDay($r['start_time']),
            ];
        }
    }

    // Site visit proof: "Did the worker visit your place?" (after check-in or after the visit time)
    $st = $pdo->prepare(
        "SELECT s.id, s.schedule_code, s.job_order_id, s.start_time, s.end_time, s.checkin_at, jo.job_order_code
         FROM schedules s
         LEFT JOIN job_orders jo ON jo.id = s.job_order_id
         WHERE COALESCE(s.client_user_id, jo.client_user_id) = ? AND s.prop_turn IS NULL AND s.status_id IN (12, 13, 14)
           AND s.customer_answer IS NULL AND (s.checkin_at IS NOT NULL OR s.end_time <= ?) AND s.end_time >= ?"
    );
    $st->execute([$userId, $now->format('Y-m-d H:i:s'), $since]);
    foreach ($st as $r) $items[] = [
        'key' => 'c-visit-check:' . $r['id'], 'type' => 'c_visit_answer', 'at' => $r['checkin_at'] ?: $r['end_time'],
        'who' => '', 'text' => 'Did our worker visit your place for', 'subject' => $r['job_order_code'] ?: $r['schedule_code'],
        'code' => $fmtDay($r['start_time']), 'link' => '/customer/job-orders', 'target_id' => (int)($r['job_order_id'] ?? 0),
    ];

    // Newest first, at most 50
    usort($items, fn($a, $b) => strcmp((string)$b['at'], (string)$a['at']));
    $items = array_slice($items, 0, 50);

    // Which ones this customer already read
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
    error_log('[SkillConnect] notifications/customer: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'Could not load notifications.']);
}