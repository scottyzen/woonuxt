<?php
// Run by wp-cli from psp-health-alert.py: sends one alert through the site's normal mail setup (WP Mail SMTP).
$mail = json_decode((string) file_get_contents($args[0]), true);
if (is_array($mail) && wp_mail($mail['to'], $mail['subject'], $mail['body'])) {
    echo 'PSP_ALERT_SENT';
}
