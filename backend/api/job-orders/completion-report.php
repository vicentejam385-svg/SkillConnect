<?php
// backend/api/job-orders/completion-report.php
// ADMIN: send the completion report (PDF) of a COMPLETE job order to the client
// (email with the PDF attached + SMS; the client can also download it in My job orders).
// Sending again replaces the report.
//   POST multipart: job_order_id, report (PDF, max 10 MB)
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../config/db.php';
require_once __DIR__ . '/../../middleware/jwt.php';
require_once __DIR__ . '/../../middleware/audit.php';
require_once __DIR__ . '/../../helpers/inquiry-flow.php';

handleCors();
header('Content-Type: application/json');

function crFail(string $msg, int $code = 422): never
{
    http_response_code($code);
    echo json_encode(['success' => false, 'error' => $msg]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') crFail('Method not allowed.', 405);
$auth = requireAdminAccess();
$id   = (int)($_POST['job_order_id'] ?? 0);
if (!$id) crFail('Job order not found.', 404);

try {
    $pdo = getDB();
    $st  = $pdo->prepare("SELECT jo.*, TRIM(CONCAT(COALESCE(c.first_name,''),' ',COALESCE(c.last_name,''))) AS client_name
                          FROM job_orders jo LEFT JOIN users c ON c.id = jo.client_user_id WHERE jo.id = ?");
    $st->execute([$id]);
    $jo = $st->fetch(PDO::FETCH_ASSOC);
    if (!$jo) crFail('Job order not found.', 404);
    if ((int)$jo['status_id'] !== JO_STATUS_COMPLETE) crFail('The completion report can be sent once the job order is Complete.');
    if (empty($jo['client_user_id'])) crFail('This job order has no client account.');

    $file = inqSaveUpload('report', 'reports', 'report_' . $id);
    if (!$file['ok']) crFail($file['error']);

    $now = jobOrderNow();
    $pdo->prepare("UPDATE job_orders SET report_path = ?, report_name = ?, report_sent_at = ? WHERE id = ?")
        ->execute([$file['path'], $file['name'], $now, $id]);
    if ($jo['report_path'] && is_file(inqAbsPath($jo['report_path']))) @unlink(inqAbsPath($jo['report_path']));

    $sent = jobReportNotify($pdo, $id);
    $code = $jo['job_order_code'] ?: ('#' . $id);
    auditLog(array_merge(auditActor($auth), [
        'action'         => 'UPDATE',
        'module'         => 'Job Orders',
        'description'    => ($jo['report_path'] ? 'Sent a new completion report for job order ' : 'Sent the completion report for job order ') . $code,
        'target_user_id' => (int)$jo['client_user_id'],
        'target_type'    => 'job_order',
        'target_id'      => $id,
        'target_label'   => $code . ' — ' . $jo['client_name'],
        'old_values'     => ['report' => $jo['report_name']],
        'new_values'     => ['report' => $file['name'], 'email' => $sent['email'], 'sms' => $sent['sms']],
        'status'         => $sent['email'] === 'sent' ? 'success' : 'failed',
    ]));

    echo json_encode([
        'success' => true,
        'message' => $sent['email'] === 'sent'
            ? 'Completion report sent to the client by email' . ($sent['sms'] === 'sent' ? ' and SMS.' : '.')
            : 'Report saved. The client can download it in their account, but the email could not be sent.',
        'report'  => ['report_path' => $file['path'], 'report_name' => $file['name'], 'report_sent_at' => $now],
    ]);
} catch (PDOException $e) {
    error_log('[completion-report] ' . $e->getMessage());
    crFail('Something went wrong. Please try again.', 500);
}