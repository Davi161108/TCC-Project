<?php
// backend/src/middlewares/auth.php

require_once __DIR__ . '/../../config/database.php';

function startSecureSession(): void {
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }

    $isHttps = (
        (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ||
        (isset($_SERVER['SERVER_PORT']) && (int) $_SERVER['SERVER_PORT'] === 443)
    );

    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');

    session_set_cookie_params([
        'lifetime' => 0,
        'path'     => '/',
        'domain'   => '',
        'secure'   => $isHttps,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);

    session_start();
}

function sendJson(int $status, array $payload): void {
    if (!headers_sent()) {
        header('Content-Type: application/json; charset=utf-8');
        header('X-Content-Type-Options: nosniff');
    }
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE);
    exit;
}

/**
 * Proteção anti-CSRF para métodos de escrita (POST, PUT, PATCH, DELETE)
 */
function verifySameOrigin(): void {
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if (in_array($method, ['GET', 'HEAD', 'OPTIONS'], true)) {
        return;
    }

    $fetchSite = strtolower((string) ($_SERVER['HTTP_SEC_FETCH_SITE'] ?? ''));
    if ($fetchSite === 'cross-site') {
        sendJson(403, ['success' => false, 'message' => 'Requisição bloqueada por política de origem.']);
    }

    $expectedHost = strtolower((string) ($_SERVER['HTTP_HOST'] ?? ''));
    if ($expectedHost === '') {
        return;
    }

    $origin = (string) ($_SERVER['HTTP_ORIGIN'] ?? $_SERVER['HTTP_REFERER'] ?? '');
    if ($origin !== '') {
        $parsedHost = strtolower((string) parse_url($origin, PHP_URL_HOST));
        $parsedPort = parse_url($origin, PHP_URL_PORT);
        $originHostPort = $parsedPort ? "{$parsedHost}:{$parsedPort}" : $parsedHost;

        if ($originHostPort !== $expectedHost && $parsedHost !== $expectedHost) {
            sendJson(403, ['success' => false, 'message' => 'Origem da requisição não autorizada.']);
        }
    }
}

/**
 * Revalida o usuário no banco para refletir promoções/revogações imediatas feitas pelo Master
 */
function syncSessionUser(PDO $pdo): bool {
    if (!isset($_SESSION['user_id'])) {
        return false;
    }

    try {
        $stmt = $pdo->prepare(
            'SELECT id, name, email, role, category_id, company_name FROM users WHERE id = :id LIMIT 1'
        );
        $stmt->execute([':id' => (int) $_SESSION['user_id']]);
        $user = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$user) {
            $_SESSION = [];
            session_destroy();
            return false;
        }

        $_SESSION['user_id']      = (int) $user['id'];
        $_SESSION['name']         = $user['name'];
        $_SESSION['email']        = $user['email'];
        $_SESSION['role']         = $user['role'];
        $_SESSION['category_id']  = $user['category_id'] !== null ? (int) $user['category_id'] : null;
        $_SESSION['company_name'] = $user['company_name'] ?: null;
        return true;
    } catch (PDOException $e) {
        error_log('Erro ao sincronizar sessão no URBS: ' . $e->getMessage());
        return true; // Mantém sessão atual em falha momentânea
    }
}

startSecureSession();
verifySameOrigin();

function requireLogin(): void {
    global $pdo;

    if (!isset($_SESSION['user_id']) || ($pdo instanceof PDO && !syncSessionUser($pdo))) {
        sendJson(401, [
            'success' => false,
            'message' => 'Acesso negado. Faça login para continuar.'
        ]);
    }
}

function requireResolverOrMaster(): void {
    requireLogin();

    if (!in_array($_SESSION['role'], ['resolver', 'master'], true)) {
        sendJson(403, [
            'success' => false,
            'message' => 'Acesso restrito a empresas solucionadoras e administradores.'
        ]);
    }
}

function requireMaster(): void {
    requireLogin();

    if ($_SESSION['role'] !== 'master') {
        sendJson(403, [
            'success' => false,
            'message' => 'Acesso restrito exclusivamente ao Administrador Master.'
        ]);
    }
}