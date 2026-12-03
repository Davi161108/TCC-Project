<?php
require_once __DIR__ . '/../../../src/middlewares/auth.php';

if (!isset($_SESSION['user_id']) || !syncSessionUser($pdo)) {
    sendJson(200, [
        'success'       => true,
        'authenticated' => false,
        'user'          => null,
    ]);
}

sendJson(200, [
    'success'       => true,
    'authenticated' => true,
    'user'          => [
        'id'           => (int) $_SESSION['user_id'],
        'name'         => $_SESSION['name'] ?? '',
        'email'        => $_SESSION['email'] ?? '',
        'role'         => $_SESSION['role'] ?? 'citizen',
        'category_id'  => $_SESSION['category_id'] ?? null,
        'company_name' => $_SESSION['company_name'] ?? null,
    ],
]);