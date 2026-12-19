<?php
// api.php - read-only JSON for the website.
// It only runs one SELECT. The database login lives in config.php (server side),
// so nothing secret ever reaches the browser.
//
// Use:  api.php   (or api.php?action=trees)   ->  {"trees":[ ... ]}

declare(strict_types=1);
require __DIR__ . '/config.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: public, max-age=300');
header('X-Content-Type-Options: nosniff');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    http_response_code(405);
    echo json_encode(['error' => 'method_not_allowed']);
    exit;
}

$action = $_GET['action'] ?? 'trees';
if ($action !== 'trees') {
    http_response_code(400);
    echo json_encode(['error' => 'unknown_action']);
    exit;
}

try {
    $pdo = get_pdo();

    // One row per individual tree record. The GPS observation is joined on,
    // so a tree with no GPS point comes back with null coordinates.
    $sql = 'SELECT t.tree_id            AS no,
                   s.scientific_name    AS sp,
                   f.family_name        AS family,
                   s.common_name        AS local,
                   si.site_name         AS site,
                   g.latitude           AS lat,
                   g.longitude          AS lng,
                   g.h_accuracy_m       AS acc,
                   t.match_confidence   AS conf,
                   g.photo_file         AS photo
            FROM tree t
            LEFT JOIN species   s  ON s.species_id = t.species_id
            LEFT JOIN family    f  ON f.family_id  = s.family_id
            LEFT JOIN site      si ON si.site_id   = t.site_id
            LEFT JOIN gps_point g  ON g.tree_id    = t.tree_id
            ORDER BY t.tree_id';

    $trees = [];
    foreach ($pdo->query($sql) as $r) {
        $trees[] = [
            'no'     => (int) $r['no'],
            'sp'     => $r['sp'],
            'family' => $r['family'],
            'local'  => $r['local'],
            'site'   => $r['site'] === null ? null : trim(preg_replace('/\s+/', ' ', $r['site'])),
            'lat'    => $r['lat'] === null ? null : (float) $r['lat'],
            'lng'    => $r['lng'] === null ? null : (float) $r['lng'],
            'acc'    => $r['acc'] === null ? null : (float) $r['acc'],
            'conf'   => $r['conf'],
            'photo'  => !empty($r['photo']) && $r['photo'] !== 'Media',
        ];
    }

    echo json_encode(['trees' => $trees], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
} catch (Throwable $e) {
    http_response_code(500);
    header('Cache-Control: no-store');
    echo json_encode(['error' => 'unavailable']);   // no details leak to visitors
}
