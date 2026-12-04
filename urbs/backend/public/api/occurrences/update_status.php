<?php
// backend/public/api/occurrences/update_status.php

require_once __DIR__ . '/../../../src/middlewares/auth.php';
require_once __DIR__ . '/../../../config/database.php';

requireResolverOrMaster();

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    sendJson(405, ['success' => false, 'message' => 'Método não permitido. Utilize POST.']);
}

$input = json_decode(file_get_contents('php://input'), true);
if (!is_array($input)) {
    sendJson(400, ['success' => false, 'message' => 'Envie os dados em formato JSON válido.']);
}

$occurrence_id = filter_var($input['occurrence_id'] ?? 0, FILTER_VALIDATE_INT);
$new_status    = $input['status'] ?? '';
$rawComment    = is_string($input['comment'] ?? null) ? trim($input['comment']) : '';

$valid_statuses = ['pending', 'in_analysis', 'in_progress', 'resolved', 'rejected'];

if (!$occurrence_id || !in_array($new_status, $valid_statuses, true)) {
    sendJson(400, ['success' => false, 'message' => 'Dados inválidos ou status incorreto.']);
}

if (mb_strlen($rawComment, 'UTF-8') > 500) {
    sendJson(400, ['success' => false, 'message' => 'O parecer técnico deve ter no máximo 500 caracteres.']);
}

if ($new_status === 'rejected' && $rawComment === '') {
    sendJson(400, ['success' => false, 'message' => 'Informe o motivo da recusa no parecer técnico.']);
}

$comment = $rawComment !== '' ? $rawComment : 'Status atualizado pela equipe responsável.';

try {
    $stmtCheck = $pdo->prepare('SELECT status, category_id FROM occurrences WHERE id = :id LIMIT 1');
    $stmtCheck->execute([':id' => $occurrence_id]);
    $occurrence = $stmtCheck->fetch(PDO::FETCH_ASSOC);

    if (!$occurrence) {
        sendJson(404, ['success' => false, 'message' => 'Ocorrência não encontrada.']);
    }

    if (
        $_SESSION['role'] === 'resolver' && (
            $_SESSION['category_id'] === null ||
            (int) $occurrence['category_id'] !== (int) $_SESSION['category_id']
        )
    ) {
        sendJson(403, [
            'success' => false,
            'message' => 'Acesso negado: esta ocorrência pertence a outra categoria de atendimento.'
        ]);
    }

    $previous_status = $occurrence['status'];

    if ($new_status === $previous_status && $rawComment === '') {
        sendJson(400, [
            'success' => false,
            'message' => 'Selecione um novo status ou escreva um parecer técnico para registrar no histórico.'
        ]);
    }

    $pdo->beginTransaction();

    $stmtUpdate = $pdo->prepare('UPDATE occurrences SET status = :status WHERE id = :id');
    $stmtUpdate->execute([
        ':status' => $new_status,
        ':id'     => $occurrence_id,
    ]);

    $stmtHistory = $pdo->prepare(
        'INSERT INTO occurrence_history (occurrence_id, user_id, previous_status, new_status, comment)
         VALUES (:occurrence_id, :user_id, :previous_status, :new_status, :comment)'
    );
    $stmtHistory->execute([
        ':occurrence_id'   => $occurrence_id,
        ':user_id'         => $_SESSION['user_id'],
        ':previous_status' => $previous_status,
        ':new_status'      => $new_status,
        ':comment'         => $comment,
    ]);

    $pdo->commit();

    sendJson(200, [
        'success'         => true,
        'message'         => 'Status atualizado com sucesso!',
        'previous_status' => $previous_status,
        'new_status'      => $new_status,
    ]);
} catch (PDOException $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('Erro ao atualizar status no Urbs: ' . $e->getMessage());
    sendJson(500, ['success' => false, 'message' => 'Erro interno ao atualizar status.']);
}