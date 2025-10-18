# 服务器同步功能部署指南

## 📋 服务器要求

为了启用服务器同步功能，你需要一个支持PHP的Web服务器：

### 最低要求
- **PHP 7.4+** (推荐 PHP 8.0+)
- **Web服务器**: Apache/Nginx/IIS
- **文件写入权限**: 服务器需要能够创建和修改JSON文件
- **HTTPS**: 推荐使用HTTPS确保数据安全

## 🚀 部署步骤

### 1. 上传文件到服务器

将以下文件上传到你的Web服务器根目录：

```
├── index.html              # 主页面
├── script.js               # JavaScript功能（已启用服务器同步）
├── lazy-loader.js          # 懒加载模块
├── api.php                 # 服务器端API
├── .htaccess              # Apache配置
├── nginx.conf             # Nginx配置参考
└── 石井街社区行政界线 (2).jpg  # 地图图片
```

### 2. 设置文件权限

确保Web服务器可以写入数据文件：

```bash
# Linux/Unix系统
chmod 755 /path/to/your/website
chmod 666 /path/to/your/website/markers_data.json  # 如果文件已存在
chown www-data:www-data /path/to/your/website      # 根据你的服务器配置调整用户组
```

### 3. 测试API端点

部署后，测试以下URL：

- **获取数据**: `GET https://yourdomain.com/api.php`
- **同步数据**: `POST https://yourdomain.com/api.php`

### 4. 配置Web服务器

#### Apache配置 (.htaccess已包含)
```apache
# 启用PHP
AddType application/x-httpd-php .php

# 允许跨域请求（如果需要）
Header always set Access-Control-Allow-Origin "*"
Header always set Access-Control-Allow-Methods "GET, POST, PUT, DELETE, OPTIONS"
Header always set Access-Control-Allow-Headers "Content-Type, Authorization"

# 保护数据文件
<Files "markers_data.json">
    Order Allow,Deny
    Deny from all
</Files>
```

#### Nginx配置
```nginx
server {
    listen 80;
    server_name yourdomain.com;
    root /var/www/your-website;
    index index.html index.php;

    # PHP处理
    location ~ \.php$ {
        fastcgi_pass unix:/var/run/php/php8.0-fpm.sock;
        fastcgi_index index.php;
        fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
        include fastcgi_params;
    }

    # 保护数据文件
    location ~ /markers_data\.json$ {
        deny all;
        return 404;
    }

    # 静态文件缓存
    location ~* \.(css|js|png|jpg|jpeg|gif|ico)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }
}
```

## 🔧 功能说明

### 服务器同步功能
- ✅ **自动同步**: 每次添加、编辑、删除标记时自动同步到服务器
- ✅ **数据备份**: 服务器数据作为主数据源，本地存储作为备份
- ✅ **冲突处理**: 优先使用服务器数据，本地数据作为fallback
- ✅ **离线支持**: 网络断开时自动切换到本地存储模式

### API端点
- `GET /api.php` - 获取所有标记数据
- `POST /api.php` - 同步标记数据到服务器
- `PUT /api.php` - 更新特定标记
- `DELETE /api.php?id=marker_id` - 删除特定标记

### 数据格式
```json
{
  "markers": [
    {
      "id": "unique_id",
      "type": "text|icon|line|circle",
      "lat": 23.123456,
      "lng": 113.123456,
      "title": "标记标题",
      "description": "标记描述",
      "categories": ["分类名称"],
      "color": "#ff0000",
      "icon": "fas fa-map-marker-alt"
    }
  ],
  "categories": ["默认", "重要地点", "商店"],
  "categoryVisibility": {
    "默认": true,
    "重要地点": true,
    "商店": true
  },
  "lastUpdate": "2025-01-14T13:53:19+00:00",
  "serverTime": 1642167199
}
```

## 🔒 安全建议

### 1. 数据文件保护
- 确保 `markers_data.json` 不能被直接访问
- 使用Web服务器配置阻止直接下载

### 2. 输入验证
- API已包含基本的输入验证
- 建议添加更严格的数据验证规则

### 3. 访问控制（可选）
如需要用户认证，可以在 `api.php` 中添加：

```php
// 简单的API密钥验证
$apiKey = $_SERVER['HTTP_X_API_KEY'] ?? '';
if ($apiKey !== 'your-secret-api-key') {
    http_response_code(401);
    echo json_encode(['error' => 'Unauthorized']);
    exit();
}
```

## 🚨 故障排除

### 常见问题

1. **500错误**: 检查PHP错误日志，通常是文件权限问题
2. **数据不同步**: 检查网络连接和API端点是否可访问
3. **CORS错误**: 确保服务器正确设置了跨域头部

### 调试模式
在浏览器开发者工具中查看：
- Network标签页：检查API请求是否成功
- Console标签页：查看JavaScript错误信息

## 📞 技术支持

如果遇到部署问题，请检查：
1. PHP版本是否符合要求
2. 文件权限是否正确设置
3. Web服务器配置是否正确
4. 防火墙是否允许HTTP/HTTPS访问