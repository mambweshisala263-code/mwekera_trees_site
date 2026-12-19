<?php
// dbtest.php - a read-only health check. It changes nothing.
require __DIR__ . '/config.php';

header('Content-Type: text/html; charset=utf-8');

try {
    $pdo = get_pdo();
    $trees = $pdo->query('SELECT COUNT(*) FROM tree')->fetchColumn();
    $gps   = $pdo->query('SELECT COUNT(*) FROM gps_point')->fetchColumn();
    $rows  = $pdo->query('SELECT scientific_name, common_name FROM species ORDER BY species_id LIMIT 5')->fetchAll();

    echo '<h1 style="color:green">It works online!</h1>';
    echo '<p>Trees: ' . (int)$trees . ' &nbsp; GPS points: ' . (int)$gps . '</p><ul>';
    foreach ($rows as $r) {
        echo '<li>' . htmlspecialchars($r['scientific_name']) . ' - '
           . htmlspecialchars($r['common_name'] ?? '') . '</li>';
    }
    echo '</ul>';
} catch (Throwable $e) {
    echo '<h1 style="color:red">Could not connect</h1>';
    echo '<p>Check the password in config.php.</p>';
}
