<?php
// backend/api/inquiries/contract.php
// ADMIN (Contacts → Contract): upload the contract PDF of a WON inquiry and send it to the client
// (email with the PDF attached + SMS). The client signs it online or by hand in My inquiries
// (api/inquiries/signed-contract.php), and the job order is created then.
// Sending again replaces the contract, only while the client hasn't signed yet.
//   POST multipart: inquiry_id, contract (PDF, max 10 MB)
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../config/db.php';
require_once __DIR__ . '/../../middleware/jwt.php';
require_once __DIR__ . '/../../middleware/audit.php';
require_once __DIR__ . '/../../helpers/inquiry-flow.php';

handleCors();
header('Content-Type: application/json');

function icFail(string $msg, int $code = 422): never
{
    http_response_code($code);
    echo json_encode(['success' => false, 'error' => $msg]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') icFail('Method not allowed.', 405);
$auth = requireAdminAccess();
$id   = (int)($_POST['inquiry_id'] ?? 0);
if (!$id) icFail('Inquiry not found.', 404);

try {
    $pdo = getDB();
    $inq = inqLoad($pdo, $id);
    if (!$inq) icFail('Inquiry not found.', 404);
    if ((int)$inq['status_id'] !== INQ_STATUS_WON) icFail('A contract can be sent once the client accepted the quotation (Won).');
    if (empty($inq['user_id'])) icFail('This inquiry has no client account yet.');
    if (!empty($inq['signed_at'])) icFail('The client already signed this contract and the job order is created. Send a new contract from Job Orders.', 409);

    $file = inqSaveUpload('contract', 'contracts', 'inqcontract_' . $id);
    if (!$file['ok']) icFail($file['error']);

    $now = jobOrderNow();
    $pdo->prepare("UPDATE inquiries SET contract_path = ?, contract_name = ?, contract_sent_at = ? WHERE id = ?")
        ->execute([$file['path'], $file['name'], $now, $id]);
    if (!empty($inq['contract_path']) && $inq['contract_path'] !== $file['path'] && is_file(inqAbsPath($inq['contract_path']))) {
        @unlink(inqAbsPath($inq['contract_path']));
    }

    $sent = inquiryContractNotify($pdo, $id);
    $code = inqCode($inq);
    auditLog(array_merge(auditActor($auth), [
        'action'         => 'UPDATE',
        'module'         => 'Inquiries',
        'description'    => (!empty($inq['contract_path']) ? 'Sent a new contract for inquiry ' : 'Sent the contract for inquiry ') . $code,
        'target_user_id' => (int)$inq['user_id'],
        'target_type'    => 'inquiry',
        'target_id'      => $id,
        'target_label'   => $code . ' — ' . inqName($inq),
        'old_values'     => ['contract' => $inq['contract_name']],
        'new_values'     => ['contract' => $file['name'], 'email' => $sent['email'], 'sms' => $sent['sms']],
        'status'         => $sent['email'] === 'sent' ? 'success' : 'failed',
    ]));

    echo json_encode([
        'success'  => true,
        'message'  => $sent['email'] === 'sent'
            ? 'Contract sent. The client can sign it online or upload a signed copy in My inquiries.'
            : 'Contract saved. The client can see it in My inquiries, but the email could not be sent.',
        'contract' => ['contract_path' => $file['path'], 'contract_name' => $file['name'], 'contract_sent_at' => $now],
    ]);
} catch (PDOException $e) {
    error_log('[inquiry contract] ' . $e->getMessage());
    icFail('Something went wrong. Please try again.', 500);
}