<?php
// backend/api/job-orders/report.php
// Everything about one job order for the "Download PDF" report, photos included.
//   GET ?id=<job order id>
// Who: the customer of the job order, or an admin.
// Photos are sent as small JPEG data (max 1000 px) so the PDF stays a reasonable size.
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../middleware/jwt.php';
require_once __DIR__ . '/../../config/db.php';

handleCors();
header('Content-Type: application/json');

function rpFail(string $msg, int $code = 422): never
{
    http_response_code($code);
    echo json_encode(['success' => false, 'error' => $msg]);
    exit;
}

/** A photo file as a small JPEG data URL: ['src' => 'data:image/jpeg;base64,...', 'w' => .., 'h' => ..] or null. */
function rpImage(?string $relPath): ?array
{
    if (!$relPath) return null;
    $rel  = ltrim(str_replace(['..', '\\'], '', $relPath), '/');
    $file = realpath(__DIR__ . '/../../../' . $rel) ?: realpath(__DIR__ . '/../../' . $rel);
    if (!$file || !is_file($file)) return null;

    $info = @getimagesize($file);
    if (!$info) return null;
    [$w, $h] = $info;
    $mime = $info['mime'] ?? '';

    // Make it smaller with GD when available
    if (function_exists('imagecreatetruecolor')) {
        $src = $mime === 'image/png' ? @imagecreatefrompng($file) : ($mime === 'image/jpeg' ? @imagecreatefromjpeg($file) : null);
        if ($src) {
            $scale = min(1, 1000 / max($w, $h));
            $nw = max(1, (int)round($w * $scale));
            $nh = max(1, (int)round($h * $scale));
            $dst = imagecreatetruecolor($nw, $nh);
            imagefill($dst, 0, 0, imagecolorallocate($dst, 255, 255, 255));   // white behind transparent PNGs
            imagecopyresampled($dst, $src, 0, 0, 0, 0, $nw, $nh, $w, $h);
            ob_start();
            imagejpeg($dst, null, 72);
            $data = ob_get_clean();
            imagedestroy($src); imagedestroy($dst);
            return ['src' => 'data:image/jpeg;base64,' . base64_encode($data), 'w' => $nw, 'h' => $nh];
        }
    }
    if (!in_array($mime, ['image/jpeg', 'image/png'], true)) return null;
    return ['src' => 'data:' . $mime . ';base64,' . base64_encode(file_get_contents($file)), 'w' => $w, 'h' => $h];
}

if ($_SERVER['REQUEST_METHOD'] !== 'GET') rpFail('Method not allowed.', 405);

$auth = requireAuth();
$uid  = (int)($auth['sub'] ?? 0);
$id   = (int)($_GET['id'] ?? 0);
if (!$id) rpFail('Job order ID is required.', 400);

try {
    $pdo = getDB();

    // Job order + contract + status + worker + customer + inquiry
    $st = $pdo->prepare(
        "SELECT jo.*, s.label AS status, ct.name AS contract_type,
                w.user_code AS w_code, w.first_name AS w_first, w.middle_name AS w_middle, w.last_name AS w_last, w.suffix AS w_suffix,
                w.email AS w_email, w.mobile AS w_mobile, wsp.name AS w_specialization,
                c.user_code AS c_code, c.first_name AS c_first, c.middle_name AS c_middle, c.last_name AS c_last, c.suffix AS c_suffix,
                c.email AS c_email, c.mobile AS c_mobile, c.phone AS c_phone, c.address AS c_address,
                i.inquiry_code, i.first_name AS i_first, i.middle_name AS i_middle, i.last_name AS i_last,
                i.email AS i_email, i.mobile AS i_mobile, i.phone AS i_phone, i.address AS i_address,
                i.reason AS i_service, i.description AS i_message, i.source AS i_source, i.created_at AS i_created,
                i.customer_answer AS i_answer, i.customer_answer_at AS i_answer_at, ist.label AS i_status
         FROM job_orders jo
         LEFT JOIN statuses s        ON s.id  = jo.status_id
         LEFT JOIN contract_types ct ON ct.id = jo.contract_type_id
         LEFT JOIN users w           ON w.id  = jo.worker_user_id
         LEFT JOIN specializations wsp ON wsp.id = w.specialization_id
         LEFT JOIN users c           ON c.id  = jo.client_user_id
         LEFT JOIN inquiries i       ON i.id  = jo.inquiry_id
         LEFT JOIN statuses ist      ON ist.id = i.status_id
         WHERE jo.id = ? LIMIT 1"
    );
    $st->execute([$id]);
    $jo = $st->fetch(PDO::FETCH_ASSOC);
    if (!$jo) rpFail('Job order not found.', 404);

    $isOwner = ($auth['role'] ?? '') === 'client' && (int)$jo['client_user_id'] === $uid;
    if (!$isOwner && !isAdminUser($auth)) rpFail('Not allowed.', 403);

    $name = fn(...$p) => trim(preg_replace('/\s+/', ' ', implode(' ', array_filter($p, fn($x) => $x !== null && $x !== ''))));

    // Finish photo (the worker's last photo when marking the job finished)
    $finishPhoto = null;
    if (!empty($jo['finish_photo_id'])) {
        $fp = $pdo->prepare("SELECT file_path FROM job_order_progress_photos WHERE id = ?");
        $fp->execute([$jo['finish_photo_id']]);
        $finishPhoto = rpImage($fp->fetchColumn() ?: null);
    }

    // Progress photos (oldest first)
    $ph = $pdo->prepare("SELECT id, file_path, upload_date FROM job_order_progress_photos WHERE job_order_id = ? ORDER BY upload_date, id");
    $ph->execute([$id]);
    $photos = [];
    foreach ($ph->fetchAll(PDO::FETCH_ASSOC) as $p) {
        $photos[] = ['date' => $p['upload_date'], 'image' => rpImage($p['file_path'])];
    }

    // Site visits (with the worker's check-in and the customer's answer)
    $vs = $pdo->prepare(
        "SELECT sc.*, s.label AS status, TRIM(CONCAT(COALESCE(w.first_name,''),' ',COALESCE(w.last_name,''))) AS worker_name
         FROM schedules sc
         LEFT JOIN statuses s ON s.id = sc.status_id
         LEFT JOIN users w    ON w.id = sc.worker_user_id
         WHERE sc.job_order_id = ? ORDER BY sc.start_time, sc.id"
    );
    $vs->execute([$id]);
    $visits = [];
    foreach ($vs->fetchAll(PDO::FETCH_ASSOC) as $v) {
        $visits[] = [
            'code'            => $v['schedule_code'],
            'type'            => $v['visit_type'],
            'start_time'      => $v['start_time'],
            'end_time'        => $v['end_time'],
            'status'          => $v['status'],
            'worker'          => $v['worker_name'],
            'notes'           => $v['description'],
            'checkin_at'      => $v['checkin_at'] ?? null,
            'checkin_note'    => $v['checkin_note'] ?? null,
            'checkin_photo'   => rpImage($v['checkin_photo'] ?? null),
            'customer_answer' => $v['customer_answer'] ?? null,
            'customer_answer_at' => $v['customer_answer_at'] ?? null,
        ];
    }

    echo json_encode([
        'success' => true,
        'report'  => [
            'job_order' => [
                'code' => $jo['job_order_code'], 'status' => $jo['status'], 'service' => $jo['i_service'] ?: $jo['description'],
                'description' => $jo['description'], 'contract_type' => $jo['contract_type'],
                'start_date' => $jo['start_date'], 'end_date' => $jo['end_date'], 'created_at' => $jo['created_at'],
                'offered_at' => $jo['offered_at'], 'accepted_at' => $jo['accepted_at'], 'assigned_by' => $jo['assigned_by'],
                'started_at' => $jo['started_at'], 'finished_at' => $jo['finished_at'], 'finish_note' => $jo['finish_note'],
                'completed_at' => $jo['completed_at'], 'completed_by' => $jo['completed_by'],
                'issue_note' => $jo['issue_note'], 'issue_at' => $jo['issue_at'],
                'finish_photo' => $finishPhoto,
            ],
            'customer' => [
                'code' => $jo['c_code'], 'name' => $name($jo['c_first'], $jo['c_middle'], $jo['c_last'], $jo['c_suffix']) ?: $name($jo['i_first'], $jo['i_middle'], $jo['i_last']),
                'email' => $jo['c_email'] ?: $jo['i_email'], 'mobile' => $jo['c_mobile'] ?: $jo['i_mobile'],
                'phone' => $jo['c_phone'] ?: $jo['i_phone'], 'address' => $jo['c_address'] ?: $jo['i_address'],
            ],
            'inquiry' => $jo['inquiry_code'] ? [
                'code' => $jo['inquiry_code'], 'status' => $jo['i_status'], 'source' => $jo['i_source'],
                'submitted_at' => $jo['i_created'], 'name' => $name($jo['i_first'], $jo['i_middle'], $jo['i_last']),
                'email' => $jo['i_email'], 'mobile' => $jo['i_mobile'], 'phone' => $jo['i_phone'], 'address' => $jo['i_address'],
                'service' => $jo['i_service'], 'message' => $jo['i_message'],
                'answer' => $jo['i_answer'], 'answer_at' => $jo['i_answer_at'],
            ] : null,
            'worker' => $jo['worker_user_id'] ? [
                'code' => $jo['w_code'], 'name' => $name($jo['w_first'], $jo['w_middle'], $jo['w_last'], $jo['w_suffix']),
                'email' => $jo['w_email'], 'mobile' => $jo['w_mobile'], 'specialization' => $jo['w_specialization'],
            ] : null,
            'visits' => $visits,
            'photos' => $photos,
        ],
    ]);
} catch (PDOException $e) {
    error_log('[job-order report] ' . $e->getMessage());
    rpFail('Could not load the job order report.', 500);
}