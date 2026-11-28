<?php
// backend/helpers/password-notice.php
// Emails a worker or client when the Super Admin resets their password.
// The email includes the new password so they can sign in right away.
// Uses the same Brevo sender as the job offer emails (helpers/job-offers.php).

require_once __DIR__ . '/job-offers.php';

/** Returns true when Brevo accepted the email. Never throws. */
function passwordResetNotice(?string $email, string $name, string $accountType, string $newPassword = ''): bool
{
    $email = trim((string)$email);
    if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) return false;

    try {
        $e    = fn($v) => htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8');
        $when = (new DateTime('now', new DateTimeZone('Asia/Manila')))->format('F j, Y \a\t g:i A');
        $url  = JOB_OFFER_APP_URL . '/login';
        $year = date('Y');
        $who  = $name !== '' ? $name : 'there';
        $acct = $accountType === 'worker' ? 'worker account' : 'account';
        $pwRow = $newPassword === '' ? '' :
            "<tr><td style='padding:6px 0;color:#6b7280;font-size:13px;font-weight:600'>New password</td>"
          . "<td style='padding:6px 0'><span style=\"font-family:Consolas,'Courier New',monospace;font-size:15px;font-weight:700;color:#065f46;background:#ffffff;border:1px solid #a7f3d0;border-radius:6px;padding:3px 8px;letter-spacing:.5px\">{$e($newPassword)}</span></td></tr>";
        $nextStep = $newPassword === ''
            ? 'Your old password no longer works. Please get your new password from Emerald Builders, then change it after you sign in.'
            : 'Your old password no longer works. Sign in with the new password above, then change it to one only you know. Do not share this email with anyone.';

        $html = "<!DOCTYPE html><html><head><meta charset='UTF-8'></head>
<body style=\"font-family:'Helvetica Neue',Arial,sans-serif;background:#f9fafb;margin:0;padding:0\">
  <div style='max-width:480px;margin:40px auto;background:#ffffff;border-radius:12px;box-shadow:0 2px 12px rgba(0,0,0,0.08);overflow:hidden'>
    <div style='background:#059669;padding:28px 40px;text-align:center'>
      <h1 style='color:#ffffff;margin:0;font-size:20px;font-weight:700'>Your password was changed</h1>
      <p style='color:#a7f3d0;margin:4px 0 0;font-size:13px'>SkillConnect · Emerald Builders and Construction</p>
    </div>
    <div style='padding:32px 40px'>
      <p style='color:#374151;font-size:15px;line-height:1.6;margin:0 0 14px'>Hi <strong>{$e($who)}</strong>,</p>
      <p style='color:#374151;font-size:15px;line-height:1.6;margin:0 0 14px'>The password of your SkillConnect {$e($acct)} was reset by the <strong>Super Admin</strong>.</p>
      <div style='background:#f0fdf4;border:1px solid #a7f3d0;border-radius:10px;padding:12px 18px;margin:20px 0'>
        <table style='width:100%;border-collapse:collapse'>
          <tr><td style='padding:6px 0;color:#6b7280;font-size:13px;font-weight:600;width:110px'>Email</td><td style='padding:6px 0;color:#065f46;font-size:14px;font-weight:600'>{$e($email)}</td></tr>
          <tr><td style='padding:6px 0;color:#6b7280;font-size:13px;font-weight:600'>Changed on</td><td style='padding:6px 0;color:#065f46;font-size:14px;font-weight:600'>{$e($when)}</td></tr>
          {$pwRow}
        </table>
      </div>
      <p style='color:#374151;font-size:15px;line-height:1.6;margin:0 0 14px'>{$e($nextStep)}</p>
      <p style='color:#b91c1c;font-size:14px;line-height:1.6;margin:0 0 14px'>If you did not ask for this, contact Emerald Builders right away.</p>
      <p style='text-align:center;margin:24px 0 8px'>
        <a href='{$e($url)}' style='display:inline-block;background:#059669;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 24px;border-radius:8px'>Go to sign in</a>
      </p>
    </div>
    <div style='background:#f3f4f6;padding:18px 40px;text-align:center;color:#9ca3af;font-size:12px'>
      &copy; {$year} Emerald Builders &amp; Construction. All rights reserved.
    </div>
  </div>
</body></html>";

        return jobOfferSendMail($email, $name, 'Your SkillConnect password was changed', $html);
    } catch (Throwable $ex) {
        error_log('[SkillConnect] Password notice failed: ' . $ex->getMessage());
        return false;
    }
}