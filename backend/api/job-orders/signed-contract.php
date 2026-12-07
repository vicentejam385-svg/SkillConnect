<?php
// backend/api/job-orders/signed-contract.php
// CLIENT: upload the signed contract of their job order (PDF, or a clear JPG / PNG photo, max 10 MB).
// Uploading again replaces the signed copy until the work starts.
//   POST multipart: job_order_id, signed
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../config/db.php';
require_once __DIR__ . '/../../middleware/jwt.php';
require_once __DIR__ . '/../../middleware/audit.php';
require_once __DIR__ . '/../../helpers/inquiry-flow.php';

handleCors();
header('Content-Type: application/json');

function scFail(string $msg, int $code = 422): never
{
    http_response_code($code);
    echo json_encode(['success' => false, 'error' => $msg]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') scFail('Method not allowed.', 405);
$auth = requireAuth();
$uid  = (int)($auth['sub'] ?? 0);
$id   = (int)($_POST['job_order_id'] ?? 0);
if (!$id) scFail('Job order not found.', 404);

try {
    $pdo = getDB();
    $st  = $pdo->prepare("SELECT jo.*, TRIM(CONCAT(COALESCE(c.first_name,''),' ',COALESCE(c.last_name,''))) AS client_name
                          FROM job_orders jo LEFT JOIN users c ON c.id = jo.client_user_id WHERE jo.id = ?");
    $st->execute([$id]);
    $jo = $st->fetch(PDO::FETCH_ASSOC);
    if (!$jo) scFail('Job order not found.', 404);
    if (($auth['role'] ?? '') !== 'client' || (int)$jo['client_user_id'] !== $uid) scFail('You can only upload the contract of your own job order.', 403);
    if (empty($jo['contract_path'])) scFail('The contract hasn’t been sent yet.');
    if (!in_array((int)$jo['status_id'], [JO_STATUS_PENDING, JO_STATUS_UNDER_REVIEW], true) && !empty($jo['signed_at'])) {
        scFail('The work has started, so the signed contract can no longer be replaced. Please contact us.');
    }

    $file = inqSaveUpload('signed', 'contracts', 'signed_' . $id, true);
    if (!$file['ok']) scFail($file['error']);

    $now = jobOrderNow();
    $pdo->prepare("UPDATE job_orders SET signed_contract_path = ?, signed_contract_name = ?, signed_at = ? WHERE id = ?")
        ->execute([$file['path'], $file['name'], $now, $id]);
    if ($jo['signed_contract_path'] && is_file(inqAbsPath($jo['signed_contract_path']))) @unlink(inqAbsPath($jo['signed_contract_path']));

    $code = $jo['job_order_code'] ?: ('#' . $id);
    auditLog(array_merge(auditActor($auth), [
        'action'         => 'UPDATE',
        'module'         => 'Job Orders',
        'description'    => 'Client uploaded the signed contract of job order ' . $code,
        'target_user_id' => $uid,
        'target_type'    => 'job_order',
        'target_id'      => $id,
        'target_label'   => $code . ' — ' . $jo['client_name'],
        'new_values'     => ['signed_contract' => $file['name']],
    ]));

    echo json_encode([
        'success'  => true,
        'message'  => 'Thank you! We received your signed contract. We will schedule the work and keep you posted.',
        'contract' => ['signed_contract_path' => $file['path'], 'signed_contract_name' => $file['name'], 'signed_at' => $now],
    ]);
} catch (PDOException $e) {
    error_log('[signed-contract] ' . $e->getMessage());
    scFail('Something went wrong. Please try again.', 500);
}