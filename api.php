<?php
header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');

// 处理预检请求
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit();
}

// 数据文件路径
$dataFile = 'markers_data.json';

// 日志函数
function logMessage($message) {
    $timestamp = date('Y-m-d H:i:s');
    error_log("[$timestamp] $message");
}

// 获取请求方法和路径
$method = $_SERVER['REQUEST_METHOD'];
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$pathParts = explode('/', trim($path, '/'));

// 路由处理
switch ($method) {
    case 'GET':
        handleGet();
        break;
    case 'POST':
        handlePost();
        break;
    case 'PUT':
        handlePut();
        break;
    case 'DELETE':
        handleDelete();
        break;
    default:
        http_response_code(405);
        echo json_encode(['error' => 'Method not allowed']);
        break;
}

// 获取所有标记数据
function handleGet() {
    global $dataFile;
    
    logMessage("GET request received");
    
    if (file_exists($dataFile)) {
        $data = file_get_contents($dataFile);
        $jsonData = json_decode($data, true);
        
        if ($jsonData === null) {
            logMessage("Data file corrupted, returning empty data");
            // 文件损坏，返回空数据
            $emptyData = [
                'markers' => [],
                'categories' => ['默认'],
                'categoryVisibility' => new stdClass(),
                'lastUpdate' => date('c'),
                'serverTime' => time()
            ];
            echo json_encode($emptyData);
        } else {
            // 确保数据结构完整
            if (!isset($jsonData['markers'])) $jsonData['markers'] = [];
            if (!isset($jsonData['categories'])) $jsonData['categories'] = ['默认'];
            if (!isset($jsonData['categoryVisibility'])) $jsonData['categoryVisibility'] = new stdClass();
            if (!isset($jsonData['lastUpdate'])) $jsonData['lastUpdate'] = date('c');
            if (!isset($jsonData['serverTime'])) $jsonData['serverTime'] = time();
            
            // 为每个标记添加时间戳（如果没有的话）
            foreach ($jsonData['markers'] as &$marker) {
                if (!isset($marker['createdAt'])) {
                    $marker['createdAt'] = date('c');
                }
                if (!isset($marker['updatedAt'])) {
                    $marker['updatedAt'] = date('c');
                }
                // 确保categories字段存在
                if (!isset($marker['categories'])) {
                    $marker['categories'] = isset($marker['category']) ? [$marker['category']] : ['默认'];
                }
            }
            
            logMessage("Returning " . count($jsonData['markers']) . " markers");
            echo json_encode($jsonData);
        }
    } else {
        logMessage("Data file not found, returning default data");
        // 文件不存在，返回默认数据
        $defaultData = [
            'markers' => [],
            'categories' => ['默认'],
            'categoryVisibility' => new stdClass(),
            'lastUpdate' => date('c'),
            'serverTime' => time()
        ];
        echo json_encode($defaultData);
    }
}

// 同步标记数据到服务器
function handlePost() {
    global $dataFile;
    
    $input = file_get_contents('php://input');
    $data = json_decode($input, true);
    
    logMessage("POST request received with data size: " . strlen($input));
    
    if ($data === null) {
        logMessage("Invalid JSON data received");
        http_response_code(400);
        echo json_encode(['error' => 'Invalid JSON data']);
        return;
    }
    
    // 验证数据结构
    if (!isset($data['markers']) || !isset($data['categories'])) {
        logMessage("Missing required fields: markers or categories");
        http_response_code(400);
        echo json_encode(['error' => 'Missing required fields: markers, categories']);
        return;
    }
    
    $currentTime = date('c');
    $serverTime = time();
    
    // 处理标记数据
    foreach ($data['markers'] as &$marker) {
        // 确保每个标记都有唯一ID
        if (!isset($marker['id'])) {
            $marker['id'] = uniqid('marker_', true);
        }
        
        // 处理多分类数据结构转换
        if (isset($marker['category']) && !isset($marker['categories'])) {
            $marker['categories'] = [$marker['category']];
            unset($marker['category']);
        }
        
        // 确保categories字段存在且为数组
        if (!isset($marker['categories']) || !is_array($marker['categories'])) {
            $marker['categories'] = ['默认'];
        }
        
        // 添加时间戳
        if (!isset($marker['createdAt'])) {
            $marker['createdAt'] = $currentTime;
        }
        $marker['updatedAt'] = $currentTime;
        
        // 确保必要字段存在
        if (!isset($marker['title'])) $marker['title'] = '未命名标记';
        if (!isset($marker['description'])) $marker['description'] = '';
        if (!isset($marker['color'])) $marker['color'] = '#ff0000';
        if (!isset($marker['icon'])) $marker['icon'] = '📍';
    }
    
    // 确保categoryVisibility字段存在
    if (!isset($data['categoryVisibility'])) {
        $data['categoryVisibility'] = new stdClass();
    }
    
    // 为新分类设置默认可见性
    foreach ($data['categories'] as $category) {
        if (!isset($data['categoryVisibility']->$category)) {
            $data['categoryVisibility']->$category = true;
        }
    }
    
    // 添加服务器时间戳
    $data['lastUpdate'] = $currentTime;
    $data['serverTime'] = $serverTime;
    
    // 保存到文件
    $result = file_put_contents($dataFile, json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
    
    if ($result !== false) {
        logMessage("Data synchronized successfully: " . count($data['markers']) . " markers");
        echo json_encode([
            'success' => true,
            'message' => 'Data synchronized successfully',
            'markerCount' => count($data['markers']),
            'categoryCount' => count($data['categories']),
            'lastUpdate' => $data['lastUpdate'],
            'serverTime' => $serverTime
        ]);
    } else {
        logMessage("Failed to save data to file");
        http_response_code(500);
        echo json_encode(['error' => 'Failed to save data']);
    }
}

// 更新特定标记
function handlePut() {
    global $dataFile;
    
    $input = file_get_contents('php://input');
    $updateData = json_decode($input, true);
    
    logMessage("PUT request received");
    
    if ($updateData === null || !isset($updateData['id'])) {
        logMessage("Invalid data or missing marker ID");
        http_response_code(400);
        echo json_encode(['error' => 'Invalid data or missing marker ID']);
        return;
    }
    
    // 读取现有数据
    if (!file_exists($dataFile)) {
        logMessage("No data file found for PUT request");
        http_response_code(404);
        echo json_encode(['error' => 'No data file found']);
        return;
    }
    
    $data = json_decode(file_get_contents($dataFile), true);
    if ($data === null) {
        logMessage("Corrupted data file");
        http_response_code(500);
        echo json_encode(['error' => 'Corrupted data file']);
        return;
    }
    
    // 查找并更新标记
    $found = false;
    $currentTime = date('c');
    
    for ($i = 0; $i < count($data['markers']); $i++) {
        if ($data['markers'][$i]['id'] === $updateData['id']) {
            // 处理多分类数据结构转换
            if (isset($updateData['category']) && !isset($updateData['categories'])) {
                $updateData['categories'] = [$updateData['category']];
                unset($updateData['category']);
            }
            // 确保categories字段存在且为数组
            if (isset($updateData['categories']) && !is_array($updateData['categories'])) {
                $updateData['categories'] = ['默认'];
            }
            
            // 保留原始创建时间
            if (!isset($updateData['createdAt']) && isset($data['markers'][$i]['createdAt'])) {
                $updateData['createdAt'] = $data['markers'][$i]['createdAt'];
            }
            
            // 更新修改时间
            $updateData['updatedAt'] = $currentTime;
            
            $data['markers'][$i] = array_merge($data['markers'][$i], $updateData);
            $found = true;
            break;
        }
    }
    
    if (!$found) {
        logMessage("Marker not found: " . $updateData['id']);
        http_response_code(404);
        echo json_encode(['error' => 'Marker not found']);
        return;
    }
    
    // 更新时间戳
    $data['lastUpdate'] = $currentTime;
    $data['serverTime'] = time();
    
    // 保存文件
    $result = file_put_contents($dataFile, json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
    
    if ($result !== false) {
        logMessage("Marker updated successfully: " . $updateData['id']);
        echo json_encode([
            'success' => true, 
            'message' => 'Marker updated successfully',
            'markerId' => $updateData['id'],
            'updatedAt' => $currentTime
        ]);
    } else {
        logMessage("Failed to update marker data");
        http_response_code(500);
        echo json_encode(['error' => 'Failed to update data']);
    }
}

// 删除特定标记
function handleDelete() {
    global $dataFile;
    
    $markerId = $_GET['id'] ?? null;
    
    logMessage("DELETE request received for marker: " . ($markerId ?? 'null'));
    
    if (!$markerId) {
        logMessage("Missing marker ID in DELETE request");
        http_response_code(400);
        echo json_encode(['error' => 'Missing marker ID']);
        return;
    }
    
    // 读取现有数据
    if (!file_exists($dataFile)) {
        logMessage("No data file found for DELETE request");
        http_response_code(404);
        echo json_encode(['error' => 'No data file found']);
        return;
    }
    
    $data = json_decode(file_get_contents($dataFile), true);
    if ($data === null) {
        logMessage("Corrupted data file");
        http_response_code(500);
        echo json_encode(['error' => 'Corrupted data file']);
        return;
    }
    
    // 查找并删除标记
    $originalCount = count($data['markers']);
    $data['markers'] = array_filter($data['markers'], function($marker) use ($markerId) {
        return $marker['id'] !== $markerId;
    });
    
    // 重新索引数组
    $data['markers'] = array_values($data['markers']);
    
    if (count($data['markers']) === $originalCount) {
        logMessage("Marker not found for deletion: " . $markerId);
        http_response_code(404);
        echo json_encode(['error' => 'Marker not found']);
        return;
    }
    
    // 更新时间戳
    $currentTime = date('c');
    $data['lastUpdate'] = $currentTime;
    $data['serverTime'] = time();
    
    // 保存文件
    $result = file_put_contents($dataFile, json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
    
    if ($result !== false) {
        logMessage("Marker deleted successfully: " . $markerId);
        echo json_encode([
            'success' => true, 
            'message' => 'Marker deleted successfully',
            'markerId' => $markerId,
            'remainingCount' => count($data['markers']),
            'deletedAt' => $currentTime
        ]);
    } else {
        logMessage("Failed to delete marker data");
        http_response_code(500);
        echo json_encode(['error' => 'Failed to delete marker']);
    }
}

// 错误处理
function handleError($errno, $errstr, $errfile, $errline) {
    http_response_code(500);
    echo json_encode([
        'error' => 'Server error',
        'message' => $errstr,
        'file' => basename($errfile),
        'line' => $errline
    ]);
    exit();
}

set_error_handler('handleError');
?>