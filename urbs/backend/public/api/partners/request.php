<?php
// backend/public/api/partners/request.php

require_once __DIR__ . '/../../../src/middlewares/auth.php';

requireLogin();

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    sendJson(405, ['success' => false, 'message' => 'Método não permitido. Utilize POST.']);
}

// Apenas cidadãos podem solicitar promoção para Empresa Solucionadora
if (($_SESSION['role'] ?? '') !== 'citizen') {
    sendJson(403, [
        'success' => false,
        'message' => 'Sua conta já possui perfil institucional ou administrativo.'
    ]);
}

$input = json_decode(file_get_contents('php://input'), true);
if (!is_array($input)) {
    sendJson(400, ['success' => false, 'message' => 'Envie os dados em formato JSON válido.']);
}

function isValidCnpj(string $digits): bool {
    if (strlen($digits) !== 14 || preg_match('/^(\d)\1{13}$/', $digits)) {
        return false;
    }
    $weights1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    $weights2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

    foreach ([[$weights1, 12], [$weights2, 13]] as [$weights, $pos]) {
        $sum = 0;
        for ($i = 0; $i < $pos; $i++) {
            $sum += ((int) $digits[$i]) * $weights[$i];
        }
        $rem = $sum % 11;
        $digit = ($rem < 2) ? 0 : (11 - $rem);
        if ((int) $digits[$pos] !== $digit) {
            return false;
        }
    }
    return true;
}

$company_name  = trim((string) ($input['company_name'] ?? ''));
$rawCnpj       = trim((string) ($input['cnpj'] ?? ''));
$cnpjDigits    = preg_replace('/\D/', '', $rawCnpj);
$category_id   = filter_var($input['category_id'] ?? 0, FILTER_VALIDATE_INT);
$justification = trim((string) ($input['justification'] ?? ''));

if ($company_name === '' || $cnpjDigits === '' || !$category_id) {
    sendJson(400, [
        'success' => false,
        'message' => 'Informe a razão social/nome da empresa, o CNPJ/MEI e a categoria de atuação.'
    ]);
}

if (mb_strlen($company_name, 'UTF-8') > 150 || mb_strlen($justification, 'UTF-8') > 2000) {
    sendJson(400, ['success' => false, 'message' => 'Um dos campos excede o limite de caracteres.']);
}

if (!isValidCnpj($cnpjDigits)) {
    sendJson(400, ['success' => false, 'message' => 'Informe um CNPJ/MEI válido (14 dígitos).']);
}

$formattedCnpj = preg_replace('/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/', '$1.$2.$3/$4-$5', $cnpjDigits);

try {
    // Validar se a categoria existe e está ativa
    $stmtCat = $pdo->prepare('SELECT id FROM categories WHERE id = :id AND active = 1 LIMIT 1');
    $stmtCat->execute([':id' => $category_id]);
    if (!$stmtCat->fetch()) {
        sendJson(400, ['success' => false, 'message' => 'A categoria selecionada não está disponível.']);
    }

    // Impedir solicitação duplicada em análise
    $stmtCheck = $pdo->prepare(
        "SELECT id FROM partner_requests WHERE user_id = :user_id AND status = 'pending' LIMIT 1"
    );
    $stmtCheck->execute([':user_id' => $_SESSION['user_id']]);
    if ($stmtCheck->fetch()) {
        sendJson(409, [
            'success' => false,
            'message' => 'Você já possui uma solicitação em análise pelo Administrador Master.'
        ]);
    }

    $stmt = $pdo->prepare(
        'INSERT INTO partner_requests (user_id, category_id, company_name, cnpj, justification)
         VALUES (:user_id, :category_id, :company_name, :cnpj, :justification)'
    );
    $stmt->execute([
        ':user_id'       => $_SESSION['user_id'],
        ':category_id'   => $category_id,
        ':company_name'  => $company_name,
        ':cnpj'          => $formattedCnpj,
        ':justification' => $justification,
    ]);

    // Impedir CNPJ já vinculado a uma empresa ativa ou em análise por outra conta
    $stmtCnpjUser = $pdo->prepare('SELECT id FROM users WHERE cnpj = :cnpj LIMIT 1');
    $stmtCnpjUser->execute([':cnpj' => $formattedCnpj]);
    if ($stmtCnpjUser->fetch()) {
        sendJson(409, [
            'success' => false,
            'message' => 'Este CNPJ/MEI já está credenciado em outra conta ativa.'
        ]);
    }

    $stmtCnpjPending = $pdo->prepare(
        "SELECT id FROM partner_requests WHERE cnpj = :cnpj AND status = 'pending' LIMIT 1"
    );
    $stmtCnpjPending->execute([':cnpj' => $formattedCnpj]);
    if ($stmtCnpjPending->fetch()) {
        sendJson(409, [
            'success' => false,
            'message' => 'Já existe uma solicitação pendente em análise para este CNPJ/MEI.'
        ]);
    }

    sendJson(201, [
        'success' => true,
        'message' => 'Solicitação enviada com sucesso! Aguarde a aprovação do Administrador Master.'
    ]);
} catch (PDOException $e) {
    error_log('Erro ao solicitar parceria no Urbs: ' . $e->getMessage());
    sendJson(500, ['success' => false, 'message' => 'Erro interno ao registrar solicitação.']);
}