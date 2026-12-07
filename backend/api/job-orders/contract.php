<?php
// backend/api/job-orders/contract.php
// ADMIN: upload the contract PDF of a job order and send it to the client
// (email with the PDF attached + SMS). The client downloads it, signs it and uploads it back
// (api/job-orders/signed-contract.php). Uploading again replaces it and asks for a new signed copy.
//   POST multipart: job_order_id, contract (PDF, max 10 MB)
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../config/db.php';
require_once __DIR__ . '/../../middleware/jwt.php';
require_once __DIR__ . '/../../middleware/audit.php';
require_once __DIR__ . '/../../helpers/inquiry-flow.php';

handleCors();
header('Content-Type: application/json');

function ctFail(string $msg, int $code = 422): never
{
    http_response_code($code);
    echo json_encode(['success' => false, 'error' => $msg]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') ctFail('Method not allowed.', 405);
$auth = requireAdminAccess();
$id   = (int)($_POST['job_order_id'] ?? 0);
if (!$id) ctFail('Job order not found.', 404);

try {
    $pdo = getDB();
    $st  = $pdo->prepare("SELECT jo.*, TRIM(CONCAT(COALESCE(c.first_name,''),' ',COALESCE(c.last_name,''))) AS client_name
                          FROM job_orders jo LEFT JOIN users c ON c.id = jo.client_user_id WHERE jo.id = ?");
    $st->execute([$id]);
    $jo = $st->fetch(PDO::FETCH_ASSOC);
    if (!$jo) ctFail('Job order not found.', 404);
    if (empty($jo['client_user_id'])) ctFail('This job order has no client account, so the contract can’t be sent.');
    if (in_array((int)$jo['status_id'], [JO_STATUS_COMPLETE, JO_STATUS_CANCELLED], true)) ctFail('This job order is already closed.');

    $file = inqSaveUpload('contract', 'contracts', 'contract_' . $id);
    if (!$file['ok']) ctFail($file['error']);

    $now = jobOrderNow();
    $pdo->prepare("UPDATE job_orders SET contract_path = ?, contract_name = ?, contract_sent_at = ?,
                          signed_contract_path = NULL, signed_contract_name = NULL, signed_at = NULL WHERE id = ?")
        ->execute([$file['path'], $file['name'], $now, $id]);
    foreach ([$jo['contract_path'], $jo['signed_contract_path']] as $old) {
        if ($old && is_file(inqAbsPath($old))) @unlink(inqAbsPath($old));
    }

    $sent = jobContractNotify($pdo, $id);
    $code = $jo['job_order_code'] ?: ('#' . $id);
    auditLog(array_merge(auditActor($auth), [
        'action'         => 'UPDATE',
        'module'         => 'Job Orders',
        'description'    => ($jo['contract_path'] ? 'Sent a new contract for job order ' : 'Sent the contract for job order ') . $code,
        'target_user_id' => (int)$jo['client_user_id'],
        'target_type'    => 'job_order',
        'target_id'      => $id,
        'target_label'   => $code . ' — ' . $jo['client_name'],
        'old_values'     => ['contract' => $jo['contract_name'], 'signed' => $jo['signed_at'] ? 'yes' : 'no'],
        'new_values'     => ['contract' => $file['name'], 'signed' => 'no', 'email' => $sent['email'], 'sms' => $sent['sms']],
        'status'         => $sent['email'] === 'sent' ? 'success' : 'failed',
    ]));

    echo json_encode([
        'success'  => true,
        'message'  => $sent['email'] === 'sent'
            ? 'Contract sent. The client can download it, sign it and upload it back.'
            : 'Contract saved. The client can see it in their account, but the email could not be sent.',
        'contract' => ['contract_path' => $file['path'], 'contract_name' => $file['name'], 'contract_sent_at' => $now],
    ]);
} catch (PDOException $e) {
    error_log('[contract] ' . $e->getMessage());
    ctFail('Something went wrong. Please try again.', 500);
}