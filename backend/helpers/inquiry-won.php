<?php
// backend/helpers/inquiry-won.php
// Marks an inquiry as Won when the client clicks "Yes, proceed" on the QUOTATION email
// (the first email only books the ocular visit, see helpers/inquiry-flow.php).
// Does the same steps as "Mark as won" on the admin Inquiries page:
//   1. find the client's account (same email; mobile only when there is no email) or create one
//   2. link the inquiry to that account
//   3. create the Pending job order (one per inquiry)
//   4. mark the inquiry Won
//   5. new account only: save a temporary password and email the login details
//      (the database trigger makes the client change it at the first sign-in)
require_once __DIR__ . '/inquiry-confirm.php';   // INQ_STATUS_*, job-offers.php (Brevo mail), Manila time
require_once __DIR__ . '/../middleware/audit.php';

const INQ_JO_PENDING   = 16;
const INQ_USER_ACTIVE  = 1;

function inquiryTempPassword(): string
{
    $chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    $p = '';
    for ($i = 0; $i < 10; $i++) $p .= $chars[random_int(0, strlen($chars) - 1)];
    return $p . 'A1';
}

function inquiryCredentialsEmailHtml(string $name, string $email, string $password): string
{
    $e = fn($v) => htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8');
    $year = date('Y');
    $login = JOB_OFFER_APP_URL . '/login';
    return "<!DOCTYPE html><html><head><meta charset='UTF-8'></head>
<body style='font-family:Helvetica Neue,Arial,sans-serif;background:#f9fafb;margin:0;padding:0'>
  <div style='max-width:480px;margin:40px auto;background:#ffffff;border-radius:12px;box-shadow:0 2px 12px rgba(0,0,0,0.08);overflow:hidden'>
    <div style='background:#059669;padding:32px 40px;text-align:center'>
      <h1 style='color:#ffffff;margin:0;font-size:22px;font-weight:700'>SkillConnect</h1>
      <p style='color:#a7f3d0;margin:4px 0 0;font-size:13px'>Emerald Builders and Construction</p>
    </div>
    <div style='padding:36px 40px'>
      <p style='color:#374151;font-size:15px;line-height:1.6;margin:0 0 16px'>Hi <strong>{$e($name)}</strong>,</p>
      <p style='color:#374151;font-size:15px;line-height:1.6;margin:0 0 16px'>Thank you for accepting our quotation. Your SkillConnect account is ready, so you can follow your project online. Sign in with:</p>
      <div style='background:#f0fdf4;border:2px solid #6ee7b7;border-radius:10px;padding:16px 20px;margin:24px 0'>
        <p style='margin:0 0 8px;font-size:13px;color:#6b7280;font-weight:600'>Email: <span style='color:#065f46;font-family:monospace;font-size:14px'>{$e($email)}</span></p>
        <p style='margin:0;font-size:13px;color:#6b7280;font-weight:600'>Password: <span style='color:#065f46;font-family:monospace;font-size:14px'>{$e($password)}</span></p>
      </div>
      <p style='text-align:center;margin:0 0 20px'><a href='{$e($login)}' style='display:inline-block;background:#059669;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 28px;border-radius:8px'>Sign in</a></p>
      <p style='color:#374151;font-size:15px;line-height:1.6;margin:0'>You will be asked to choose your own password the first time you sign in.</p>
    </div>
    <div style='background:#f3f4f6;padding:20px 40px;text-align:center;color:#9ca3af;font-size:12px'>&copy; {$year} Emerald Builders &amp; Construction. All rights reserved.</div>
  </div>
</body></html>";
}

/** Email for a client who already has an account: the quotation was accepted (no new login details). */
function inquiryAcceptedEmailHtml(string $name, string $code, string $email): string
{
    $e = fn($v) => htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8');
    $year = date('Y');
    $login = JOB_OFFER_APP_URL . '/login';
    return "<!DOCTYPE html><html><head><meta charset='UTF-8'></head>
<body style='font-family:Helvetica Neue,Arial,sans-serif;background:#f9fafb;margin:0;padding:0'>
  <div style='max-width:480px;margin:40px auto;background:#ffffff;border-radius:12px;box-shadow:0 2px 12px rgba(0,0,0,0.08);overflow:hidden'>
    <div style='background:#059669;padding:32px 40px;text-align:center'>
      <h1 style='color:#ffffff;margin:0;font-size:22px;font-weight:700'>Quotation accepted</h1>
      <p style='color:#a7f3d0;margin:4px 0 0;font-size:13px'>SkillConnect · Emerald Builders and Construction</p>
    </div>
    <div style='padding:36px 40px'>
      <p style='color:#374151;font-size:15px;line-height:1.6;margin:0 0 16px'>Hi <strong>{$e($name)}</strong>,</p>
      <p style='color:#374151;font-size:15px;line-height:1.6;margin:0 0 16px'>Thank you for accepting our quotation for inquiry <strong>{$e($code)}</strong>. Next, we will send you the contract.</p>
      <p style='color:#374151;font-size:15px;line-height:1.6;margin:0 0 20px'>You already have a SkillConnect account, so there is nothing new to set up. Sign in with your email (<strong>{$e($email)}</strong>) and your usual password.</p>
      <p style='text-align:center;margin:0 0 8px'><a href='{$e($login)}' style='display:inline-block;background:#059669;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 28px;border-radius:8px'>Sign in</a></p>
    </div>
    <div style='background:#f3f4f6;padding:20px 40px;text-align:center;color:#9ca3af;font-size:12px'>&copy; {$year} Emerald Builders &amp; Construction. All rights reserved.</div>
  </div>
</body></html>";
}

/**
 * Returns ['ok' => true, 'new_account' => bool, 'email_sent' => bool, 'job_order_id' => null (job order comes later)]
 *      or ['ok' => false, 'reason' => 'decided' | 'not_client' | 'error'].
 * Never throws.
 */
function inquiryAutoWon(PDO $pdo, int $inquiryId): array
{
    $tempPassword = null; $newAccount = false; $userId = null; $joId = null; $inq = null;
    try {
        $pdo->beginTransaction();
        $st = $pdo->prepare("SELECT * FROM inquiries WHERE id = ? FOR UPDATE");
        $st->execute([$inquiryId]);
        $inq = $st->fetch(PDO::FETCH_ASSOC);
        if (!$inq || (int)$inq['status_id'] !== INQ_STATUS_NEW) { $pdo->rollBack(); return ['ok' => false, 'reason' => 'decided']; }

        $email  = trim((string)($inq['email'] ?? ''));
        $mobile = trim((string)($inq['mobile'] ?? ''));
        $userId = !empty($inq['user_id']) ? (int)$inq['user_id'] : null;

        // 1. the client's account
        if (!$userId) {
            if ($email !== '') {
                $f = $pdo->prepare("SELECT id, type FROM users WHERE LOWER(TRIM(email)) = LOWER(?) LIMIT 1");
                $f->execute([$email]);
            } else {
                $f = $pdo->prepare("SELECT id, type FROM users WHERE type = 'client' AND mobile = ? LIMIT 1");
                $f->execute([$mobile]);
            }
            if ($u = $f->fetch(PDO::FETCH_ASSOC)) {
                if ($u['type'] !== 'client') { $pdo->rollBack(); return ['ok' => false, 'reason' => 'not_client']; }
                $userId = (int)$u['id'];
            }
        }
        if (!$userId) {
            $pdo->prepare(
                "INSERT INTO users (type, first_name, last_name, email, mobile, address, status_id)
                 VALUES ('client', ?, ?, ?, ?, ?, ?)"
            )->execute([
                trim((string)$inq['first_name']), trim((string)$inq['last_name']),
                $email ?: null, $mobile ?: null, trim((string)($inq['address'] ?? '')) ?: null, INQ_USER_ACTIVE,
            ]);
            $userId = (int)$pdo->lastInsertId();
            $newAccount = true;
            // temporary password: the trigger tr_users_temp_password marks it for change at the first sign-in
            $tempPassword = inquiryTempPassword();
            $pdo->prepare("UPDATE users SET password = ?, status_id = ? WHERE id = ?")
                ->execute([password_hash($tempPassword, PASSWORD_BCRYPT), INQ_USER_ACTIVE, $userId]);
        }

        // 2. link the inquiry
        $pdo->prepare("UPDATE inquiries SET user_id = ? WHERE id = ?")->execute([$userId, $inquiryId]);

        // 3. No job order yet: it is created later (after the contract is signed).
        //    The ocular visit of the inquiry gets the client's account.
        $pdo->prepare("UPDATE schedules SET client_user_id = COALESCE(client_user_id, ?) WHERE inquiry_id = ? AND visit_type = 'ocular'")
            ->execute([$userId, $inquiryId]);

        // 4. Won (the quotation was accepted)
        $now = jobOrderNow();
        $pdo->prepare("UPDATE inquiries SET customer_answer = COALESCE(customer_answer, 'proceed'), customer_answer_at = COALESCE(customer_answer_at, ?),
                              quote_answer = 'proceed', quote_answer_at = ?, stage = NULL, status_id = ? WHERE id = ?")
            ->execute([$now, $now, INQ_STATUS_WON, $inquiryId]);
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        error_log('[inquiry-won] inquiry ' . $inquiryId . ': ' . $e->getMessage());
        return ['ok' => false, 'reason' => 'error'];
    }

    // audit trail (never breaks the flow)
    try {
        $who  = trim($inq['first_name'] . ' ' . $inq['last_name']);
        $code = $inq['inquiry_code'] ?: ('#' . $inquiryId);

        $actor = ['actor_user_id' => $userId, 'actor_name' => $who, 'actor_type' => 'client'];
        if ($newAccount) auditLog($actor + [
            'action' => 'CREATE', 'module' => 'Client Access',
            'description' => 'Client account created for "' . $who . '" (client proceeded with inquiry ' . $code . ')',
            'target_user_id' => $userId, 'target_type' => 'users', 'target_id' => $userId, 'target_label' => $who,
            'new_values' => ['name' => $who, 'type' => 'client', 'status' => 'Active'], 'status' => 'success',
        ]);

        auditLog($actor + [
            'action' => 'STATUS_CHANGE', 'module' => 'Inquiries',
            'description' => 'Client accepted the quotation of inquiry ' . $code . ' (marked as Won automatically)',
            'target_type' => 'inquiry', 'target_id' => $inquiryId, 'target_label' => $code . ' — ' . $who,
            'old_values' => ['customer_answer' => $inq['customer_answer'], 'status_id' => (int)$inq['status_id']],
            'new_values' => ['customer_answer' => 'proceed', 'status_id' => INQ_STATUS_WON], 'status' => 'success',
        ]);
    } catch (Throwable $e) { error_log('[inquiry-won] audit: ' . $e->getMessage()); }

    // 5. Email (after the commit, so a slow email never undoes anything)
    //    New account: login details.  Existing account: "quotation accepted", no new password.
    $sent = false;
    if (!empty($inq['email'])) {
        $name = trim((string)$inq['first_name']) ?: 'Client';
        $sent = $newAccount
            ? jobOfferSendMail($inq['email'], $name, 'Your SkillConnect Account is Ready!',
                inquiryCredentialsEmailHtml($name, $inq['email'], $tempPassword))
            : jobOfferSendMail($inq['email'], $name, 'Quotation accepted – ' . ($inq['inquiry_code'] ?: ('#' . $inquiryId)),
                inquiryAcceptedEmailHtml($name, $inq['inquiry_code'] ?: ('#' . $inquiryId), $inq['email']));
    }
    return ['ok' => true, 'new_account' => $newAccount, 'email_sent' => $sent, 'job_order_id' => null];
}