<?php
// backend/public/api/occurrences/create.php

require_once __DIR__ . '/../../../src/middlewares/auth.php';
require_once __DIR__ . '/../../../config/database.php';

requireLogin();

header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Método não permitido.'], JSON_UNESCAPED_UNICODE);
    exit;
}

$contentType = (string) ($_SERVER['CONTENT_TYPE'] ?? '');
$isMultipart = stripos($contentType, 'multipart/form-data') !== false || !empty($_POST) || !empty($_FILES);

if ($isMultipart) {
    $input = $_POST;
} else {
    $rawBody = file_get_contents('php://input');
    $input = json_decode($rawBody, true);
}

if (!is_array($input) || (empty($input) && (int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > 0)) {
    $tooLarge = $isMultipart && empty($_POST) && empty($_FILES) && (int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > 0;
    http_response_code($tooLarge ? 413 : 400);
    echo json_encode([
        'success' => false,
        'message' => $tooLarge
            ? 'A imagem enviada ultrapassa o limite permitido pelo servidor.'
            : 'Envie os dados da ocorrência em formato válido.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$title       = trim((string) ($input['title'] ?? ''));
$description = trim((string) ($input['description'] ?? ''));
$address     = trim((string) ($input['address'] ?? ''));
$category_id = filter_var($input['category_id'] ?? 0, FILTER_VALIDATE_INT);
$latitude    = $input['latitude'] ?? null;
$longitude   = $input['longitude'] ?? null;

if ($title === '' || $description === '' || !$category_id || $latitude === null || $longitude === null) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'Preencha todos os campos obrigatórios e a localização.'], JSON_UNESCAPED_UNICODE);
    exit;
}

if (mb_strlen($title, 'UTF-8') < 3 || mb_strlen($description, 'UTF-8') < 8) {
    sendJson(400, ['success' => false, 'message' => 'Informe um título (mín. 3 caracteres) e uma descrição detalhada (mín. 8 caracteres).']);
}

if (mb_strlen($title, 'UTF-8') > 150 || mb_strlen($address, 'UTF-8') > 180 || mb_strlen($description, 'UTF-8') > 1500) {
    sendJson(400, ['success' => false, 'message' => 'Um dos campos excede o tamanho permitido.']);
}

$latitude  = filter_var($latitude, FILTER_VALIDATE_FLOAT);
$longitude = filter_var($longitude, FILTER_VALIDATE_FLOAT);
if ($latitude === false || $longitude === false || $latitude < -17.25 || $latitude > -16.15 || $longitude < -44.45 || $longitude > -43.25) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'Selecione um ponto dentro do território de Montes Claros.'], JSON_UNESCAPED_UNICODE);
    exit;
}

// ================= VALIDAÇÃO OPCIONAL DA FOTO =================
$photoUrl = null;
$savedFilePath = null;

if (isset($_FILES['photo']) && is_array($_FILES['photo']) && (int) $_FILES['photo']['error'] !== UPLOAD_ERR_NO_FILE) {
    $file = $_FILES['photo'];
    $err  = (int) $file['error'];

    if ($err === UPLOAD_ERR_INI_SIZE || $err === UPLOAD_ERR_FORM_SIZE) {
        http_response_code(413);
        echo json_encode(['success' => false, 'message' => 'A foto deve ter no máximo 5 MB.'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    if ($err !== UPLOAD_ERR_OK || !is_uploaded_file($file['tmp_name'])) {
        http_response_code(400);
        echo json_encode(['success' => false, 'message' => 'Falha ao receber a imagem enviada.'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    if ((int) $file['size'] > 5 * 1024 * 1024) {
        http_response_code(413);
        echo json_encode(['success' => false, 'message' => 'A foto deve ter no máximo 5 MB.'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    $allowedMimes = [
        'image/jpeg' => 'jpg',
        'image/png'  => 'png',
        'image/webp' => 'webp',
    ];

    $mime = null;
    if (class_exists('finfo')) {
        $finfo = new finfo(FILEINFO_MIME_TYPE);
        $mime = $finfo->file($file['tmp_name']) ?: null;
    }
    if (!$mime) {
        $imgInfo = @getimagesize($file['tmp_name']);
        $mime = $imgInfo['mime'] ?? null;
    }

    if (!$mime || !isset($allowedMimes[$mime])) {
        http_response_code(400);
        echo json_encode(['success' => false, 'message' => 'Formato de imagem inválido. Envie JPG, PNG ou WebP.'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    $uploadDir = __DIR__ . '/../../../../public/uploads/occurrences';
    if (!is_dir($uploadDir) && !mkdir($uploadDir, 0755, true) && !is_dir($uploadDir)) {
        http_response_code(500);
        echo json_encode(['success' => false, 'message' => 'Não foi possível preparar a pasta de imagens.'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // Impede listagem de diretório e execução acidental de scripts dentro de uploads
    $htaccessPath = $uploadDir . '/.htaccess';
    if (!is_file($htaccessPath)) {
        @file_put_contents($htaccessPath, "Options -Indexes\n<FilesMatch \"\\.(php|phtml|php5|phar)$\">\n    Require all denied\n</FilesMatch>\n");
    }

    $ext = $allowedMimes[$mime];
    $filename = sprintf('occ_%s_%s.%s', date('Ymd_His'), bin2hex(random_bytes(6)), $ext);
    $destPath = $uploadDir . '/' . $filename;

    if (!move_uploaded_file($file['tmp_name'], $destPath)) {
        http_response_code(500);
        echo json_encode(['success' => false, 'message' => 'Não foi possível salvar a foto no servidor.'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    $savedFilePath = $destPath;
    $photoUrl = 'uploads/occurrences/' . $filename;
}

try {
    // Validar se a categoria existe e está ativa
    $stmtCat = $pdo->prepare('SELECT id FROM categories WHERE id = :id AND active = 1 LIMIT 1');
    $stmtCat->execute([':id' => $category_id]);
    if (!$stmtCat->fetch()) {
        if ($savedFilePath && is_file($savedFilePath)) {
            @unlink($savedFilePath);
        }
        http_response_code(400);
        echo json_encode(['success' => false, 'message' => 'Categoria inválida ou inativa.'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    $pdo->beginTransaction();

    $sqlOccurrence = "INSERT INTO occurrences (user_id, category_id, title, description, address, latitude, longitude, photo_url, status)
                      VALUES (:user_id, :category_id, :title, :description, :address, :latitude, :longitude, :photo_url, 'pending')";

    $stmt = $pdo->prepare($sqlOccurrence);
    $stmt->execute([
        ':user_id'     => $_SESSION['user_id'],
        ':category_id' => $category_id,
        ':title'       => $title,
        ':description' => $description,
        ':address'     => $address,
        ':latitude'    => $latitude,
        ':longitude'   => $longitude,
        ':photo_url'   => $photoUrl,
    ]);

    $occurrence_id = (int) $pdo->lastInsertId();

    $sqlHistory = "INSERT INTO occurrence_history (occurrence_id, user_id, new_status, comment)
                   VALUES (:occurrence_id, :user_id, 'pending', 'Ocorrência registrada pelo cidadão.')";

    $stmtHistory = $pdo->prepare($sqlHistory);
    $stmtHistory->execute([
        ':occurrence_id' => $occurrence_id,
        ':user_id'       => $_SESSION['user_id'],
    ]);

    $pdo->commit();

    http_response_code(201);
    echo json_encode([
        'success'       => true,
        'message'       => 'Ocorrência registrada com sucesso!',
        'occurrence_id' => $occurrence_id,
        'photo_url'     => $photoUrl,
    ], JSON_UNESCAPED_UNICODE);

} catch (PDOException $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    if ($savedFilePath && is_file($savedFilePath)) {
        @unlink($savedFilePath);
    }

    error_log('Erro ao registrar ocorrência no Urbs: ' . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Erro interno ao registrar a ocorrência.'
    ], JSON_UNESCAPED_UNICODE);
}