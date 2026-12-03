<?php
// backend/public/api/partners/manage.php

require_once __DIR__ . '/../../../src/middlewares/auth.php';

requireMaster();

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    try {
        $sql = "SELECT pr.id, pr.company_name, pr.cnpj, pr.justification, pr.status,
                       pr.review_note, pr.created_at, pr.reviewed_at,
                       u.id AS user_id, u.name AS user_name, u.email AS user_email,
                       c.id AS category_id, c.name AS category_name
                FROM partner_requests pr
                JOIN users u ON pr.user_id = u.id
                JOIN categories c ON pr.category_id = c.id
                ORDER BY FIELD(pr.status, 'pending', 'approved', 'rejected'), pr.created_at DESC";
        $stmt = $pdo->query($sql);

        sendJson(200, ['success' => true, 'data' => $stmt->fetchAll(PDO::FETCH_ASSOC)]);
    } catch (PDOException $e) {
        error_log('Erro ao listar solicitações no Urbs: ' . $e->getMessage());
        sendJson(500, ['success' => false, 'message' => 'Erro ao listar solicitações.']);
    }
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $input = json_decode(file_get_contents('php://input'), true);
    if (!is_array($input)) {
        sendJson(400, ['success' => false, 'message' => 'Envie os dados em formato JSON válido.']);
    }

    $request_id  = filter_var($input['request_id'] ?? 0, FILTER_VALIDATE_INT);
    $action      = (string) ($input['action'] ?? '');
    $review_note = trim((string) ($input['review_note'] ?? ''));

    if (!$request_id || !in_array($action, ['approve', 'reject'], true)) {
        sendJson(400, ['success' => false, 'message' => 'Informe um request_id válido e a ação (approve ou reject).']);
    }

    if ($action === 'reject' && mb_strlen($review_note, 'UTF-8') < 5) {
        sendJson(400, ['success' => false, 'message' => 'Informe o motivo da recusa (mín. 5 caracteres) para notificar o solicitante.']);
    }

    if (mb_strlen($review_note, 'UTF-8') > 500) {
        sendJson(400, ['success' => false, 'message' => 'O parecer deve ter no máximo 500 caracteres.']);
    }

    if ($action === 'approve' && $review_note === '') {
        $review_note = 'Credenciamento institucional aprovado pelo Administrador Master.';
    }

    try {
        $stmtReq = $pdo->prepare('SELECT * FROM partner_requests WHERE id = :id LIMIT 1');
        $stmtReq->execute([':id' => $request_id]);
        $reqData = $stmtReq->fetch(PDO::FETCH_ASSOC);

        if (!$reqData) {
            sendJson(404, ['success' => false, 'message' => 'Solicitação não encontrada.']);
        }

        if ($reqData['status'] !== 'pending') {
            sendJson(409, ['success' => false, 'message' => 'Esta solicitação já foi analisada anteriormente.']);
        }

        $newStatus = ($action === 'approve') ? 'approved' : 'rejected';

        $pdo->beginTransaction();

        $stmtUpdateReq = $pdo->prepare(
            'UPDATE partner_requests
                SET status = :status,
                    review_note = :review_note,
                    reviewed_at = NOW()
              WHERE id = :id'
        );
        $stmtUpdateReq->execute([
            ':status'      => $newStatus,
            ':review_note' => $review_note,
            ':id'          => $request_id,
        ]);

        if ($action === 'approve') {
            $stmtPromote = $pdo->prepare(
                "UPDATE users
                    SET role = 'resolver',
                        category_id = :category_id,
                        company_name = :company_name,
                        cnpj = :cnpj
                  WHERE id = :user_id AND role <> 'master'"
            );
            $stmtPromote->execute([
                ':category_id'  => $reqData['category_id'],
                ':company_name' => $reqData['company_name'],
                ':cnpj'         => $reqData['cnpj'],
                ':user_id'      => $reqData['user_id'],
            ]);
        }

        $pdo->commit();

        sendJson(200, [
            'success' => true,
            'message' => $action === 'approve'
                ? 'Empresa aprovada e promovida a Solucionadora com sucesso!'
                : 'Solicitação recusada. O solicitante será notificado com o seu parecer.'
        ]);
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        error_log('Erro ao gerenciar parceria no Urbs: ' . $e->getMessage());
        sendJson(500, ['success' => false, 'message' => 'Erro interno ao processar solicitação.']);
    }
}

sendJson(405, ['success' => false, 'message' => 'Método não permitido.']);