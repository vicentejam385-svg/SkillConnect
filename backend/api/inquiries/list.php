<?php
// backend/api/inquiries/list.php
// Admins see all inquiries; clients only their own.   ?source=online|walk_in to filter.
// Each inquiry includes customer_answer (proceed / cancel / null), sms_status and email_status,
// its stage (awaiting_reply / ocular / quotation / call_requested), the ocular visit and the quotation.
require_once __DIR__ . '/../../cors.php';
require_once __DIR__ . '/../../config/db.php';
require_once __DIR__ . '/../../middleware/jwt.php';

handleCors();
header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Method not allowed.']);
    exit;
}

$auth = requireAuth();
const IL_FILE_HOST = 'https://saddlebrown-swan-877763.hostingersite.com';

try {
    $pdo = getDB();

    $search  = trim($_GET['search'] ?? '');
    $status  = trim($_GET['status'] ?? '');
    $source  = trim($_GET['source'] ?? '');
    $page    = max(1, (int)($_GET['page'] ?? 1));
    $perPage = min(500, max(1, (int)($_GET['per_page'] ?? 20)));
    $offset  = ($page - 1) * $perPage;

    $where  = ['1=1'];
    $params = [];

    // Admins see ALL inquiries. Clients only see their own.
    if (!isAdminUser($auth)) {
        $scopeUserId = (int)($auth['sub'] ?? 0);
        if (!$scopeUserId) {
            echo json_encode([
                'success'    => true,
                'inquiries'  => [],
                'pagination' => ['total' => 0, 'page' => 1, 'per_page' => $perPage, 'pages' => 0],
            ]);
            exit;
        }
        $where[]  = 'i.user_id = ?';
        $params[] = $scopeUserId;
    }

    if ($status !== '') {
        if (ctype_digit($status)) { $where[] = 'i.status_id = ?'; }
        else                      { $where[] = 's.label = ?'; }
        $params[] = $status;
    }
    if (in_array($source, ['online', 'walk_in'], true)) {
        $where[]  = 'i.source = ?';
        $params[] = $source;
    }
    if ($search !== '') {
        $like    = "%$search%";
        $where[] = "(CONCAT(i.first_name,' ',i.last_name) LIKE ? OR i.email LIKE ? OR i.mobile LIKE ? OR i.inquiry_code LIKE ?)";
        array_push($params, $like, $like, $like, $like);
    }

    $whereStr = implode(' AND ', $where);
    $from     = "FROM inquiries i LEFT JOIN statuses s ON s.id = i.status_id
                 -- the latest ocular visit of the inquiry that isn't cancelled
                 LEFT JOIN schedules ov ON ov.id = (SELECT MAX(x.id) FROM schedules x
                                                    WHERE x.inquiry_id = i.id AND x.visit_type = 'ocular' AND x.status_id <> 15)
                 LEFT JOIN statuses os ON os.id = ov.status_id
                 LEFT JOIN users ow ON ow.id = ov.worker_user_id
                 WHERE $whereStr";

    $countStmt = $pdo->prepare("SELECT COUNT(*) $from");
    $countStmt->execute($params);
    $total = (int)$countStmt->fetchColumn();

    // $perPage and $offset are already clamped to ints above, safe to inline.
    $dataStmt = $pdo->prepare(
        "SELECT i.*,
                i.user_id AS contact_id,
                CONCAT(i.first_name,' ',i.last_name) AS full_name,
                s.label AS status,
                (SELECT jo.job_order_code FROM job_orders jo WHERE jo.inquiry_id = i.id LIMIT 1) AS job_order_code,
                ov.id AS ocular_id, ov.schedule_code AS ocular_code, ov.start_time AS ocular_start, ov.end_time AS ocular_end,
                os.label AS ocular_status, (ov.checkin_at IS NOT NULL) AS ocular_checked_in,
                NULLIF(TRIM(CONCAT(COALESCE(ow.first_name,''),' ',COALESCE(ow.last_name,''))), '') AS ocular_worker
         $from
         ORDER BY i.id DESC LIMIT $perPage OFFSET $offset"
    );
    $dataStmt->execute($params);

    $rows = $dataStmt->fetchAll(PDO::FETCH_ASSOC);
    foreach ($rows as &$r) {
        unset($r['respond_token_hash'], $r['quote_token_hash']);   // the private links never leave the server
        $r['quote_url'] = $r['quote_path'] ? IL_FILE_HOST . '/' . ltrim($r['quote_path'], '/') : null;
        $r['ocular_checked_in'] = (bool)$r['ocular_checked_in'];
        if (!isAdminUser($auth)) unset($r['sms_error']);
    }
    unset($r);

    echo json_encode([
        'success'    => true,
        'inquiries'  => $rows,
        'pagination' => [
            'total'    => $total,
            'page'     => $page,
            'per_page' => $perPage,
            'pages'    => (int)ceil($total / $perPage),
        ],
    ]);
} catch (PDOException $e) {
    http_response_code(500);
    error_log($e->getMessage());
    echo json_encode(['success' => false, 'error' => 'Database error.']);
}