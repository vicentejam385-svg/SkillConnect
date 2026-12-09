<?php
// backend/api/inquiries/signed-contract.php
// CLIENT (My inquiries): the signed contract of their WON inquiry.
//   GET  ?inquiry_id=..   -> the contract PDF as base64 (used by "Sign online" to add the signature page)
//   POST multipart: inquiry_id, signed (file), method = online | upload, signed_name (online only)
//        online: the PDF with the signature page (made in the browser)
//        upload: a PDF, or a clear JPG / PNG photo of the contract signed by hand
// Saving it creates the job order (Pending, with the contract and the signed copy) and tells the admin (bell)
// and the client (email + SMS). The signed copy can't be replaced afterwards.
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../config/db.php';
require_once __DIR__ . '/../../middleware/jwt.php';
require_once __DIR__ . '/../../middleware/audit.php';
require_once __DIR__ . '/../../helpers/inquiry-flow.php';

handleCors();
header('Content-Type: application/json');

function isFail(string $msg, int $code = 422): never
{
    http_response_code($code);
    echo json_encode(['success' => false, 'error' => $msg]);
    exit;
}

$method = $_SERVER['REQUEST_METHOD'];
if (!in_array($method, ['GET', 'POST'], true)) isFail('Method not allowed.', 405);

$auth = requireAuth();
$uid  = (int)($auth['sub'] ?? 0);
$id   = (int)($method === 'GET' ? ($_GET['inquiry_id'] ?? 0) : ($_POST['inquiry_id'] ?? 0));
if (!$id) isFail('Inquiry not found.', 404);

try {
    $pdo = getDB();
    $inq = inqLoad($pdo, $id);
    if (!$inq) isFail('Inquiry not found.', 404);
    if (($auth['role'] ?? '') !== 'client' || (int)$inq['user_id'] !== $uid) isFail('You can only sign the contract of your own inquiry.', 403);
    if ((int)$inq['status_id'] !== INQ_STATUS_WON) isFail('This inquiry is not accepted yet.');
    if (empty($inq['contract_path'])) isFail('The contract hasn’t been sent yet.');

    // ── GET: the contract file for "Sign online" ──
    if ($method === 'GET') {
        $abs = inqAbsPath($inq['contract_path']);
        if (!is_file($abs)) isFail('The contract file could not be found. Please contact us.', 404);
        echo json_encode(['success' => true, 'name' => $inq['contract_name'], 'base64' => base64_encode((string)file_get_contents($abs))]);
        exit;
    }

    // ── POST: save the signed copy, then create the job order ──
    if (!empty($inq['signed_at'])) isFail('You already signed this contract.', 409);
    $how  = ($_POST['method'] ?? '') === 'online' ? 'online' : 'upload';
    $name = trim(preg_replace('/\s+/', ' ', (string)($_POST['signed_name'] ?? '')));
    if ($how === 'online') {
        if (mb_strlen($name) < 3) isFail('Type your full name to sign.');
        if (mb_strlen($name) > 150) isFail('The name is too long.');
    }

    $file = inqSaveUpload('signed', 'contracts', 'inqsigned_' . $id, $how === 'upload');
    if (!$file['ok']) isFail($file['error']);

    $now  = jobOrderNow();
    $joId = 0;
    $pdo->beginTransaction();
    try {
        $upd = $pdo->prepare("UPDATE inquiries SET signed_contract_path = ?, signed_contract_name = ?, signed_at = ?, signed_method = ?, signed_name = ?
                              WHERE id = ? AND signed_at IS NULL");
        $upd->execute([$file['path'], $file['name'], $now, $how, $how === 'online' ? $name : null, $id]);
        if ($upd->rowCount() !== 1) throw new RuntimeException('already_signed');

        // One job order per inquiry (Pending), with the contract and the signed copy
        $d = $pdo->prepare("SELECT id FROM job_orders WHERE inquiry_id = ? LIMIT 1");
        $d->execute([$id]);
        $joId = (int)($d->fetchColumn() ?: 0);
        if (!$joId) {
            $pdo->prepare(
                "INSERT INTO job_orders (worker_user_id, client_user_id, inquiry_id, description, status_id,
                                         contract_path, contract_name, contract_sent_at, signed_contract_path, signed_contract_name, signed_at)
                 VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
            )->execute([$uid, $id, $inq['reason'], JO_STATUS_PENDING,
                        $inq['contract_path'], $inq['contract_name'], $inq['contract_sent_at'], $file['path'], $file['name'], $now]);
            $joId = (int)$pdo->lastInsertId();
        } else {
            $pdo->prepare("UPDATE job_orders SET contract_path = ?, contract_name = ?, contract_sent_at = ?,
                                  signed_contract_path = ?, signed_contract_name = ?, signed_at = ? WHERE id = ?")
                ->execute([$inq['contract_path'], $inq['contract_name'], $inq['contract_sent_at'], $file['path'], $file['name'], $now, $joId]);
        }
        // The ocular visit of the inquiry is kept on the job order
        $ov = $pdo->prepare("SELECT id FROM schedules WHERE inquiry_id = ? AND visit_type = 'ocular' ORDER BY id DESC LIMIT 1");
        $ov->execute([$id]);
        if ($ovId = (int)$ov->fetchColumn()) {
            $pdo->prepare("UPDATE job_orders SET schedule_id = COALESCE(schedule_id, ?) WHERE id = ?")->execute([$ovId, $joId]);
        }
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        if (is_file($file['abs'])) @unlink($file['abs']);
        if ($e->getMessage() === 'already_signed') isFail('You already signed this contract.', 409);
        throw $e;
    }

    $jc = $pdo->prepare("SELECT job_order_code FROM job_orders WHERE id = ?");
    $jc->execute([$joId]);
    $joCode = $jc->fetchColumn() ?: ('#' . $joId);
    $code   = inqCode($inq);
    $who    = inqName($inq);
    $actor  = auditActor($auth);
    auditLog(array_merge($actor, [
        'action' => 'UPDATE', 'module' => 'Inquiries',
        'description' => $who . ' signed the contract of inquiry ' . $code . ($how === 'online' ? ' online' : ' (uploaded a signed copy)'),
        'target_user_id' => $uid, 'target_type' => 'inquiry', 'target_id' => $id, 'target_label' => $code . ' — ' . $who,
        'new_values' => ['signed_contract' => $file['name'], 'method' => $how], 'status' => 'success',
    ]));
    auditLog(array_merge($actor, [
        'action' => 'CREATE', 'module' => 'Job Orders',
        'description' => 'Job order ' . $joCode . ' created for "' . $who . '" (signed contract of inquiry ' . $code . ')',
        'target_user_id' => $uid, 'target_type' => 'job_order', 'target_id' => $joId, 'target_label' => $joCode . ' — ' . $who,
        'new_values' => ['client' => $who, 'status' => 'Pending'], 'status' => 'success',
    ]));

    inquirySignedNotify($pdo, $id, $joCode);

    echo json_encode([
        'success'        => true,
        'message'        => 'Thank you! We received your signed contract. Your job order ' . $joCode . ' is created.',
        'job_order_code' => $joCode,
    ]);
} catch (Throwable $e) {
    error_log('[inquiry signed-contract] ' . $e->getMessage());
    isFail('Something went wrong. Please try again.', 500);
}