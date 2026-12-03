<?php
// backend/public/api/occurrences/delete.php

require_once __DIR__ . '/../../../src/middlewares/auth.php';
require_once __DIR__ . '/../../../config/database.php';

requireLogin();

header('Content-Type: application/json; charset=utf-8');

if (!in_array($_SERVER['REQUEST_METHOD'], ['POST', 'DELETE'], true)) {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Método não permitido. Utilize DELETE ou POST.'], JSON_UNESCAPED_UNICODE);
    exit;
}

$input = json_decode(file_get_contents('php://input'), true);
if (!is_array($input)) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'Envie os dados em formato JSON válido.'], JSON_UNESCAPED_UNICODE);
    exit;
}

$occurrence_id = filter_var($input['occurrence_id'] ?? 0, FILTER_VALIDATE_INT);
if (!$occurrence_id) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'Informe o ID da ocorrência para exclusão.'], JSON_UNESCAPED_UNICODE);
    exit;
}

try {
    $stmtCheck = $pdo->prepare('SELECT user_id, status, photo_url FROM occurrences WHERE id = :id LIMIT 1');
    $stmtCheck->execute([':id' => $occurrence_id]);
    $occurrence = $stmtCheck->fetch(PDO::FETCH_ASSOC);

    if (!$occurrence) {
        http_response_code(404);
        echo json_encode(['success' => false, 'message' => 'Ocorrência não encontrada.'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    $isMaster = ($_SESSION['role'] === 'master');
    $isOwnerPending = ((int) $occurrence['user_id'] === (int) $_SESSION['user_id'] && $occurrence['status'] === 'pending');

    if (!$isMaster && !$isOwnerPending) {
        http_response_code(403);
        echo json_encode([
            'success' => false,
            'message' => 'Sem permissão para excluir. Cidadãos só podem excluir ocorrências próprias ainda pendentes.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    $pdo->beginTransaction();

    $stmtDelHistory = $pdo->prepare('DELETE FROM occurrence_history WHERE occurrence_id = :id');
    $stmtDelHistory->execute([':id' => $occurrence_id]);

    $stmtDelOcc = $pdo->prepare('DELETE FROM occurrences WHERE id = :id');
    $stmtDelOcc->execute([':id' => $occurrence_id]);

    $pdo->commit();

    // Remove o arquivo físico da foto se pertencer à pasta public/uploads/occurrences
    if (!empty($occurrence['photo_url'])) {
        $uploadsRoot = realpath(__DIR__ . '/../../../../public/uploads/occurrences');
        $targetFile  = realpath(__DIR__ . '/../../../../public/' . ltrim((string) $occurrence['photo_url'], '/'));
        if ($uploadsRoot && $targetFile && str_starts_with($targetFile, $uploadsRoot . DIRECTORY_SEPARATOR) && is_file($targetFile)) {
            @unlink($targetFile);
        }
    }

    http_response_code(200);
    echo json_encode([
        'success' => true,
        'message' => 'Ocorrência excluída com sucesso!'
    ], JSON_UNESCAPED_UNICODE);

} catch (PDOException $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('Erro ao excluir ocorrência no Urbs: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Erro interno ao excluir a ocorrência.'], JSON_UNESCAPED_UNICODE);
}