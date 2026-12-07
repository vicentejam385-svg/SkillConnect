<?php
// backend/api/inquiries/quotation.php
// ADMIN: upload the quotation PDF for an inquiry and send it to the client
// (email with the PDF attached + "Yes, proceed / Request a call / No, cancel", and an SMS).
// Allowed after the ocular visit (the worker checked in or the visit is done). Sending again replaces it.
//   POST multipart: inquiry_id, quotation (PDF, max 10 MB)
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../config/db.php';
require_once __DIR__ . '/../../middleware/jwt.php';
require_once __DIR__ . '/../../middleware/audit.php';
require_once __DIR__ . '/../../helpers/inquiry-flow.php';

handleCors();
header('Content-Type: application/json');

function qtFail(string $msg, int $code = 422): never
{
    http_response_code($code);
    echo json_encode(['success' => false, 'error' => $msg]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') qtFail('Method not allowed.', 405);
$auth = requireAdminAccess();
$id   = (int)($_POST['inquiry_id'] ?? 0);
if (!$id) qtFail('Inquiry not found.', 404);

try {
    $pdo = getDB();
    $inq = inqLoad($pdo, $id);
    if (!$inq) qtFail('Inquiry not found.', 404);
    if ($why = inquiryQuoteBlock($pdo, $inq)) qtFail($why);

    $file = inqSaveUpload('quotation', 'quotations', 'quote_' . $id);
    if (!$file['ok']) qtFail($file['error']);

    $oldPath = $inq['quote_path'];
    $sent    = inquirySendQuote($pdo, $inq, $file);
    $again   = (int)$inq['quote_version'] > 0;
    $code    = inqCode($inq);

    auditLog(array_merge(auditActor($auth), [
        'action'       => 'UPDATE',
        'module'       => 'Inquiries',
        'description'  => ($again ? 'Sent an updated quotation for inquiry ' : 'Sent the quotation for inquiry ') . $code,
        'target_type'  => 'inquiry',
        'target_id'    => $id,
        'target_label' => $code . ' — ' . inqName($inq),
        'old_values'   => ['stage' => $inq['stage'], 'quotation' => $inq['quote_name']],
        'new_values'   => ['stage' => 'quotation', 'quotation' => $file['name'], 'email' => $sent['email'], 'sms' => $sent['sms']],
        'status'       => $sent['email'] === 'sent' ? 'success' : 'failed',
    ]));
    // The old file is no longer used
    if ($oldPath && $oldPath !== $file['path'] && is_file(inqAbsPath($oldPath))) @unlink(inqAbsPath($oldPath));

    if ($sent['email'] !== 'sent') {
        qtFail('The quotation was saved, but the email could not be sent. Check the email address and the Brevo setup, then send it again.', 502);
    }
    echo json_encode([
        'success' => true,
        'message' => 'Quotation sent to ' . $inq['email'] . ($sent['sms'] === 'sent' ? ' and by SMS.' : '.'),
        'notify'  => $sent,
    ]);
} catch (PDOException $e) {
    error_log('[quotation] ' . $e->getMessage());
    qtFail('Something went wrong. Please try again.', 500);
}