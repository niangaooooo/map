#!/bin/bash

# 石井街社区地图标记系统 - 自动部署脚本
# 适用于 Ubuntu/Debian/CentOS 系统

echo "🚀 开始部署石井街社区地图标记系统..."

# 检查是否为root用户
if [ "$EUID" -ne 0 ]; then 
    echo "❌ 请使用root权限运行此脚本"
    echo "使用方法: sudo bash deploy.sh"
    exit 1
fi

# 检测系统类型
if [ -f /etc/debian_version ]; then
    DISTRO="debian"
    echo "📋 检测到 Debian/Ubuntu 系统"
elif [ -f /etc/redhat-release ]; then
    DISTRO="redhat"
    echo "📋 检测到 CentOS/RHEL 系统"
else
    echo "❌ 不支持的系统类型"
    exit 1
fi

# 安装Nginx
echo "📦 安装Nginx..."
if [ "$DISTRO" = "debian" ]; then
    apt update
    apt install -y nginx
elif [ "$DISTRO" = "redhat" ]; then
    yum install -y epel-release
    yum install -y nginx
fi

# 启动并启用Nginx
systemctl start nginx
systemctl enable nginx

# 创建网站目录
SITE_DIR="/var/www/map-marker"
echo "📁 创建网站目录: $SITE_DIR"
mkdir -p $SITE_DIR

# 设置权限
chown -R www-data:www-data $SITE_DIR 2>/dev/null || chown -R nginx:nginx $SITE_DIR

echo "📋 请将以下文件上传到 $SITE_DIR 目录："
echo "  - index.html"
echo "  - script.js"
echo "  - 石井街社区行政界线 (2).jpg"
echo "  - .htaccess (可选)"
echo ""

# 创建Nginx配置
NGINX_CONF="/etc/nginx/sites-available/map-marker"
if [ "$DISTRO" = "redhat" ]; then
    NGINX_CONF="/etc/nginx/conf.d/map-marker.conf"
fi

echo "⚙️ 创建Nginx配置文件..."
cat > $NGINX_CONF << 'EOF'
server {
    listen 80;
    server_name _;  # 替换为您的域名
    root /var/www/map-marker;
    index index.html;
    
    # 启用gzip压缩
    gzip on;
    gzip_vary on;
    gzip_min_length 1024;
    gzip_types
        text/plain
        text/css
        text/xml
        text/javascript
        application/javascript
        application/xml+rss
        application/json
        image/svg+xml;
    
    # 主页面
    location / {
        try_files $uri $uri/ /index.html;
        add_header Cache-Control "no-cache, must-revalidate";
    }
    
    # 静态资源缓存
    location ~* \.(css|js|png|jpg|jpeg|gif|ico|svg)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
        access_log off;
    }
    
    # HTML文件短期缓存
    location ~* \.html$ {
        expires 1h;
        add_header Cache-Control "public";
    }
    
    # 安全头
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "no-referrer-when-downgrade" always;
    
    # 隐藏Nginx版本
    server_tokens off;
}
EOF

# 启用站点配置（仅Debian/Ubuntu）
if [ "$DISTRO" = "debian" ]; then
    ln -sf /etc/nginx/sites-available/map-marker /etc/nginx/sites-enabled/
    # 删除默认站点
    rm -f /etc/nginx/sites-enabled/default
fi

# 测试Nginx配置
echo "🔍 测试Nginx配置..."
nginx -t

if [ $? -eq 0 ]; then
    echo "✅ Nginx配置测试通过"
    # 重载Nginx配置
    systemctl reload nginx
    echo "🔄 Nginx配置已重载"
else
    echo "❌ Nginx配置测试失败"
    exit 1
fi

# 检查防火墙
echo "🔥 检查防火墙设置..."
if command -v ufw >/dev/null 2>&1; then
    ufw allow 'Nginx Full'
    echo "✅ UFW防火墙已配置"
elif command -v firewall-cmd >/dev/null 2>&1; then
    firewall-cmd --permanent --add-service=http
    firewall-cmd --permanent --add-service=https
    firewall-cmd --reload
    echo "✅ Firewalld防火墙已配置"
fi

# 获取服务器IP
SERVER_IP=$(curl -s ifconfig.me 2>/dev/null || curl -s ipinfo.io/ip 2>/dev/null || hostname -I | awk '{print $1}')

echo ""
echo "🎉 部署完成！"
echo ""
echo "📋 部署信息："
echo "  网站目录: $SITE_DIR"
echo "  Nginx配置: $NGINX_CONF"
echo "  服务器IP: $SERVER_IP"
echo ""
echo "📝 接下来的步骤："
echo "1. 将网站文件上传到: $SITE_DIR"
echo "2. 设置域名解析到: $SERVER_IP"
echo "3. 修改Nginx配置中的server_name"
echo "4. 访问: http://$SERVER_IP 或 http://您的域名"
echo ""
echo "🔧 常用命令："
echo "  重启Nginx: systemctl restart nginx"
echo "  查看日志: tail -f /var/log/nginx/error.log"
echo "  测试配置: nginx -t"
echo ""

# 创建上传脚本
cat > /root/upload-files.sh << 'EOF'
#!/bin/bash
# 文件上传辅助脚本

SITE_DIR="/var/www/map-marker"

echo "📁 网站文件目录: $SITE_DIR"
echo "📋 需要上传的文件："
echo "  - index.html"
echo "  - script.js"  
echo "  - 石井街社区行政界线 (2).jpg"
echo ""
echo "💡 上传方法："
echo "1. 使用SCP: scp file.html root@server:$SITE_DIR/"
echo "2. 使用SFTP客户端连接到服务器"
echo "3. 使用rsync同步整个目录"
echo ""
echo "🔍 检查文件："
ls -la $SITE_DIR/
EOF

chmod +x /root/upload-files.sh

echo "📄 已创建文件上传辅助脚本: /root/upload-files.sh"
echo "   运行 bash /root/upload-files.sh 查看上传说明"
echo ""
echo "✨ 部署脚本执行完成！"