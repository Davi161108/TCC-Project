<?php
// backend/public/api/partners/my_status.php

require_once __DIR__ . '/../../../src/middlewares/auth.php';

requireLogin();

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    sendJson(405, ['success' => false, 'message' => 'Método não permitido. Utilize GET.']);
}

try {
    $sql = "SELECT pr.id, pr.company_name, pr.cnpj, pr.justification, pr.status,
                   pr.review_note, pr.created_at, pr.reviewed_at,
                   pr.category_id, c.name AS category_name
            FROM partner_requests pr
            JOIN categories c ON pr.category_id = c.id
            WHERE pr.user_id = :user_id
            ORDER BY pr.created_at DESC, pr.id DESC
            LIMIT 1";

    $stmt = $pdo->prepare($sql);
    $stmt->execute([':user_id' => (int) $_SESSION['user_id']]);
    $latest = $stmt->fetch(PDO::FETCH_ASSOC);

    sendJson(200, [
        'success' => true,
        'request' => $latest ?: null,
    ]);
} catch (PDOException $e) {
    error_log('Erro ao consultar status de parceria no Urbs: ' . $e->getMessage());
    sendJson(500, ['success' => false, 'message' => 'Não foi possível consultar o status da solicitação.']);
}