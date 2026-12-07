<?php
// backend/api/schedules/workers.php
// Admin: workers who could go on a site visit.
//   GET ?job_order_id=..&start=..&end=..&exclude=<visit id>      (visit of a job order)
//   GET ?inquiry_id=..&start=..&end=..&exclude=<visit id>        (ocular visit of an inquiry)
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../config/db.php';
require_once __DIR__ . '/../../middleware/jwt.php';
require_once __DIR__ . '/../../helpers/site-visits.php';

handleCors();
header('Content-Type: application/json');

requireAdminAccess();

$jobId     = (int)($_GET['job_order_id'] ?? 0);
$inquiryId = (int)($_GET['inquiry_id'] ?? 0);
if (!$jobId && !$inquiryId) {
    http_response_code(400);
    echo json_encode(['success' => false, 'error' => 'job_order_id or inquiry_id is required.']);
    exit;
}

try {
    $pdo   = getDB();
    $start = svNormalizeTime($_GET['start'] ?? '');
    $end   = svNormalizeTime($_GET['end'] ?? '');
    $excl  = (int)($_GET['exclude'] ?? 0) ?: null;

    if (!$jobId) {
        // Ocular visit of an inquiry: workers with the inquiry's service (and a valid license)
        $jo = svInquiryAsJob($pdo, $inquiryId);
        echo json_encode([
            'success'       => true,
            'service'       => $jo['service'],
            'allowed_types' => ['ocular'],
            'workers'       => svWorkerOptions($pdo, $jo, $start, $end, $excl),
        ]);
        exit;
    }

    $jo = svLoadJob($pdo, $jobId);
    if (!$jo) {
        http_response_code(404);
        echo json_encode(['success' => false, 'error' => 'Job order not found.']);
        exit;
    }

    // Job orders don't get new ocular visits (they belong to the inquiry now). When editing an older
    // ocular visit of a job order, that type stays.
    $allowed = svAllowedTypes((int)$jo['status_id']);
    if ($excl) {
        $t = $pdo->prepare("SELECT visit_type FROM schedules WHERE id = ?");
        $t->execute([$excl]);
        if ($t->fetchColumn() === 'ocular' && !in_array('ocular', $allowed, true)) array_unshift($allowed, 'ocular');
    }

    echo json_encode([
        'success'       => true,
        'service'       => $jo['service'],
        'allowed_types' => $allowed,
        'workers'       => svWorkerOptions($pdo, $jo, $start, $end, $excl),
    ]);
} catch (PDOException $e) {
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'Database error.', 'detail' => $e->getMessage()]);
}