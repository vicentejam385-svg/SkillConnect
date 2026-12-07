<?php
// backend/api/inquiries/update.php
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../config/db.php';
require_once __DIR__ . '/../../middleware/jwt.php';
require_once __DIR__ . '/../../middleware/audit.php';
require_once __DIR__ . '/../../helpers/inquiry-flow.php';

handleCors();
header('Content-Type: application/json');

if (!in_array($_SERVER['REQUEST_METHOD'], ['PUT', 'PATCH'])) {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Method not allowed.']);
    exit;
}

$auth = requireAdminAccess();

$body = json_decode(file_get_contents('php://input'), true) ?? [];
$id   = (int)($body['id'] ?? 0);

if (!$id) {
    http_response_code(422);
    echo json_encode(['success' => false, 'error' => 'Inquiry id is required.']);
    exit;
}

try {
    $pdo = getDB();

    $existing = $pdo->prepare("SELECT i.*, s.label AS status_label
                               FROM inquiries i LEFT JOIN statuses s ON s.id = i.status_id
                               WHERE i.id = ?");
    $existing->execute([$id]);
    $before = $existing->fetch(PDO::FETCH_ASSOC);
    if (!$before) {
        http_response_code(404);
        echo json_encode(['success' => false, 'error' => 'Inquiry not found.']);
        exit;
    }

    // contact_id -> user_id in the new schema
    $fields = ['first_name', 'last_name', 'email', 'address', 'phone', 'mobile',
               'description', 'reason', 'status_id', 'user_id', 'source'];

    if (array_key_exists('source', $body) && !in_array($body['source'], ['online', 'walk_in'], true)) {
        http_response_code(422);
        echo json_encode(['success' => false, 'error' => 'Source must be online or walk_in.']);
        exit;
    }

    // Optional: allow the frontend to send a status label ("Won", "Lost", "New")
    if (!array_key_exists('status_id', $body) && !empty($body['status'])) {
        $s = $pdo->prepare("SELECT id FROM statuses WHERE entity = 'inquiry' AND label = ?");
        $s->execute([$body['status']]);
        $sid = $s->fetchColumn();
        if ($sid) $body['status_id'] = (int)$sid;
    }

    $set = []; $params = [];
    foreach ($fields as $f) {
        if (array_key_exists($f, $body)) { $set[] = "$f = ?"; $params[] = $body[$f]; }
    }

    if (!$set) {
        http_response_code(422);
        echo json_encode(['success' => false, 'error' => 'No fields to update.']);
        exit;
    }

    $params[] = $id;
    $pdo->prepare("UPDATE inquiries SET " . implode(', ', $set) . " WHERE id = ?")->execute($params);

    // Closed (Won / Lost) by the admin: no stage any more, and an open ocular visit is cancelled
    if (array_key_exists('status_id', $body) && in_array((int)$body['status_id'], [INQ_STATUS_WON, INQ_STATUS_LOST], true)
        && (int)$before['status_id'] === INQ_STATUS_NEW) {
        $pdo->prepare("UPDATE inquiries SET stage = NULL WHERE id = ?")->execute([$id]);
        if ((int)$body['status_id'] === INQ_STATUS_LOST) {
            inquiryCloseVisits($pdo, $id, 'The inquiry was closed, so this ocular visit is cancelled.');
        }
    }

    // Replaces the missing v_inquiries_full view
    $view = $pdo->prepare("
        SELECT i.*,
               CONCAT(i.first_name, ' ', i.last_name) AS full_name,
               s.label AS status
        FROM inquiries i
        LEFT JOIN statuses s ON s.id = i.status_id
        WHERE i.id = ?
    ");
    $view->execute([$id]);
    $updated = $view->fetch(PDO::FETCH_ASSOC);

    // Work out which fields really changed
    $chgOld = []; $chgNew = [];
    foreach ($fields as $f) {
        if (array_key_exists($f, $body) && (string)($before[$f] ?? '') !== (string)$body[$f]) {
            $chgOld[$f] = $before[$f] ?? null;
            $chgNew[$f] = $body[$f];
        }
    }
    // Show the status as a readable label instead of a number
    if (isset($chgNew['status_id'])) {
        $chgOld['status'] = $before['status_label'] ?? null;
        $chgNew['status'] = $updated['status'] ?? null;
        unset($chgOld['status_id'], $chgNew['status_id']);
    }

    if ($chgNew) {
        [$chgOld, $chgNew] = auditMaskSensitive($chgOld, $chgNew);
        $statusChanged = isset($chgNew['status']);
        $name = trim($before['first_name'] . ' ' . $before['last_name']);
        auditLog(array_merge(auditActor($auth), [
            'action'       => $statusChanged ? 'STATUS_CHANGE' : 'UPDATE',
            'module'       => 'Inquiries',
            'description'  => $statusChanged
                ? 'Changed inquiry ' . $before['inquiry_code'] . ' status from "' . ($chgOld['status'] ?? '—') . '" to "' . ($chgNew['status'] ?? '—') . '"'
                : 'Updated inquiry ' . $before['inquiry_code'] . ' (' . implode(', ', array_keys($chgNew)) . ')',
            'target_type'  => 'inquiry',
            'target_id'    => $id,
            'target_label' => $before['inquiry_code'] . ' — ' . $name,
            'old_values'   => $chgOld,
            'new_values'   => $chgNew,
        ]));
    }

    echo json_encode(['success' => true, 'inquiry' => $updated]);
} catch (PDOException $e) {
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'Database error.', 'detail' => $e->getMessage()]);
}