// 全局变量
let map;
let currentTool = null;
let currentCategory = '默认';
let markers = [];
let categories = ['默认'];
let editingMarker = null;
let drawingLayer = null;

// 云存储键名（保留本地备份功能）
const CLOUD_STORAGE_KEY = 'mapMarkers_cloud';

// 配置
const API_BASE_URL = './api.php'; // 默认使用服务器接口
let isServerSyncEnabled = true; // 优先启用服务器同步
let lastServerSync = null;

// 分类可见性管理
let categoryVisibility = {};

// 时间过滤器状态
let timeFilter = {
    enabled: false,
    startDate: null,
    endDate: null
};

// 性能优化：防抖函数
function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

// 性能优化：节流函数
function throttle(func, limit) {
    let inThrottle;
    return function() {
        const args = arguments;
        const context = this;
        if (!inThrottle) {
            func.apply(context, args);
            inThrottle = true;
            setTimeout(() => inThrottle = false, limit);
        }
    }
}

// 防抖的UI更新函数
const debouncedUpdateUI = debounce(() => {
    updateMarkersList();
    saveToLocalStorage();
    syncToServer();
}, 300);

// 初始化地图
function initMap() {
    console.log('开始初始化地图...');
    
    // 显示加载指示器
    const loadingIndicator = document.getElementById('loadingIndicator');
    if (loadingIndicator) {
        loadingIndicator.style.display = 'block';
    }
    
    // 检查地图容器
    const mapContainer = document.getElementById('map');
    if (!mapContainer) {
        console.error('地图容器未找到');
        return;
    }
    
    console.log('地图容器尺寸:', mapContainer.offsetWidth, 'x', mapContainer.offsetHeight);
    
    // 创建地图容器 - 优化配置
    map = L.map('map', {
        crs: L.CRS.Simple,
        minZoom: -3,
        maxZoom: 5,
        zoomControl: true,
        preferCanvas: true, // 使用Canvas渲染提升性能
        renderer: L.canvas({ 
            padding: 0.5, // 减少渲染边距
            tolerance: 0 // 减少点击容差以提升性能
        }),
        // 性能优化选项
        zoomAnimation: true,
        fadeAnimation: true,
        markerZoomAnimation: true,
        // 减少重绘频率
        updateWhenIdle: true,
        updateWhenZooming: false,
        // 新增性能优化选项
        trackResize: true,
        boxZoom: true,
        doubleClickZoom: true,
        dragging: true,
        // 禁用不必要的功能以提升性能
        keyboard: false,
        scrollWheelZoom: true,
        tap: false, // 禁用移动端tap事件
        touchZoom: true,
        // 渲染优化
        worldCopyJump: false,
        closePopupOnClick: true,
        bounceAtZoomLimits: false
    });

    // 优化图片加载
    loadMapImage();
    
    // 创建绘图图层组 - 使用FeatureGroup提升性能
    drawingLayer = L.featureGroup().addTo(map);
    
    // 绑定地图点击事件（使用节流优化）
    map.on('click', throttle(onMapClick, 100));
    
    // 添加地图加载完成事件
    map.whenReady(() => {
        console.log('地图渲染完成');
        // 预热渲染器
        map.invalidateSize();
    });
    
    console.log('地图初始化完成');
}

// 图片缓存管理
const imageCache = new Map();

// 分块加载配置
const CHUNK_LOADING_CONFIG = {
    // 图片质量层级（从低到高）
    qualityLevels: [
        { name: 'web', file: '石井街社区行政界线 (2)_web.jpg', description: '快速预览' },
        { name: 'balanced', file: '石井街社区行政界线 (2)_balanced.jpg', description: '平衡质量' },
        { name: 'hq', file: '石井街社区行政界线 (2)_hq.jpg', description: '高质量' }
    ],
    // 加载延迟（毫秒）
    loadDelay: 100
};

// 预加载图片函数
function preloadImage(src) {
    return new Promise((resolve, reject) => {
        if (imageCache.has(src)) {
            resolve(imageCache.get(src));
            return;
        }
        
        const img = new Image();
        img.onload = () => {
            imageCache.set(src, img);
            resolve(img);
        };
        img.onerror = reject;
        img.src = src;
    });
}

// 渐进式图片加载函数
function loadImageProgressively(bounds, onProgress, onComplete, onError) {
    const levels = CHUNK_LOADING_CONFIG.qualityLevels;
    let currentLevel = 0;
    let currentOverlay = null;
    
    function loadNextLevel() {
        if (currentLevel >= levels.length) {
            onComplete();
            return;
        }
        
        const level = levels[currentLevel];
        const startTime = Date.now();
        
        // 更新进度显示
        onProgress({
            level: currentLevel + 1,
            total: levels.length,
            description: level.description,
            file: level.file
        });
        
        preloadImage(level.file)
            .then(() => {
                const loadTime = Date.now() - startTime;
                console.log(`${level.description}加载完成，耗时: ${loadTime}ms`);
                
                // 移除之前的图层
                if (currentOverlay) {
                    map.removeLayer(currentOverlay);
                }
                
                // 创建新的图层
                currentOverlay = L.imageOverlay(level.file, bounds, {
                    opacity: 0,
                    alt: `石井街社区地图 - ${level.description}`,
                    interactive: false,
                    bubblingMouseEvents: false,
                    crossOrigin: null
                });
                
                currentOverlay.addTo(map);
                
                // 淡入动画
                let opacity = 0;
                const fadeIn = setInterval(() => {
                    opacity += 0.2;
                    currentOverlay.setOpacity(opacity);
                    if (opacity >= 1) {
                        clearInterval(fadeIn);
                        
                        // 延迟后加载下一级别
                        currentLevel++;
                        setTimeout(loadNextLevel, CHUNK_LOADING_CONFIG.loadDelay);
                    }
                }, 30);
                
                // 如果是第一层，立即适配边界
                if (currentLevel === 0) {
                    map.fitBounds(bounds);
                }
            })
            .catch((error) => {
                console.error(`${level.description}加载失败:`, error);
                // 尝试加载下一级别
                currentLevel++;
                setTimeout(loadNextLevel, CHUNK_LOADING_CONFIG.loadDelay);
            });
    }
    
    loadNextLevel();
}

// 优化的图片加载函数
function loadMapImage() {
    // 估算图片尺寸（根据实际图片调整）
    const imageWidth = 1200;
    const imageHeight = 900;
    
    // 设置图片边界
    const bounds = [[0, 0], [imageHeight, imageWidth]];
    
    // 显示加载进度
    const loadingIndicator = document.getElementById('loadingIndicator');
    if (loadingIndicator) {
        loadingIndicator.innerHTML = `
            <div class="progress-container">
                <div class="spinner"></div>
                <div class="progress-text" id="progress-text">正在初始化地图...</div>
                <div class="progress-bar">
                    <div class="progress-fill" id="progress-fill" style="width:0%;"></div>
                </div>
                <div class="progress-stage" id="progress-stage">准备加载</div>
            </div>
        `;
        loadingIndicator.style.display = 'block';
    }
    
    const progressText = document.getElementById('progress-text');
    const progressFill = document.getElementById('progress-fill');
    const progressStage = document.getElementById('progress-stage');
    
    // 添加加载进度监听
    const startTime = Date.now();
    
    // 使用渐进式加载
    loadImageProgressively(
        bounds,
        // 进度回调
        (progress) => {
            if (progressText) {
                progressText.textContent = `正在加载${progress.description}`;
            }
            if (progressFill) {
                const percentage = ((progress.level - 1) / progress.total) * 100;
                progressFill.style.width = `${percentage}%`;
            }
            if (progressStage) {
                progressStage.textContent = `第 ${progress.level} 层，共 ${progress.total} 层`;
            }
        },
        // 完成回调
        () => {
            const totalTime = Date.now() - startTime;
            console.log(`地图分块加载完成，总耗时: ${totalTime}ms`);
            
            // 显示完成状态
            if (progressText) {
                progressText.textContent = '地图加载完成';
            }
            if (progressFill) {
                progressFill.style.width = '100%';
            }
            if (progressStage) {
                progressStage.textContent = `加载完成，耗时 ${totalTime}ms`;
            }
            
            // 隐藏加载指示器
            if (loadingIndicator) {
                setTimeout(() => {
                    loadingIndicator.style.display = 'none';
                }, 800);
            }
        },
        // 错误回调
        (error) => {
            console.error('地图分块加载失败:', error);
            if (loadingIndicator) {
                loadingIndicator.innerHTML = '<div class="progress-container" style="background:rgba(255,0,0,0.9);"><div class="progress-text">地图加载失败</div><div class="progress-stage">请检查网络连接或刷新页面重试</div></div>';
            }
        }
    );
}

// 地图点击事件处理
function onMapClick(e) {
    if (!currentTool) return;
    
    const latlng = e.latlng;
    
    switch(currentTool) {
        case 'text':
        case 'icon':
            showMarkerModal(latlng, currentTool);
            break;
        case 'line':
            // 画线模式下，点击事件由 addLinePoint 处理
            if (!isDrawingLine) {
                startDrawingLine(latlng);
            }
            break;
        case 'circle':
            startDrawingCircle(latlng);
            break;
    }
}

// 显示标记编辑模态框
function showMarkerModal(latlng, type, marker = null) {
    editingMarker = { latlng, type, id: marker ? marker.id : null };
    
    const modal = document.getElementById('markerModal');
    const titleInput = document.getElementById('markerTitle');
    const descriptionInput = document.getElementById('markerDescription');
    const dateInput = document.getElementById('markerDate');
    const iconGroup = document.getElementById('iconGroup');
    
    // 重置表单
    titleInput.value = '';
    descriptionInput.value = '';
    dateInput.value = new Date().toISOString().split('T')[0]; // 默认为今天
    
    if (marker) {
        // 编辑模式
        titleInput.value = marker.title || '';
        descriptionInput.value = marker.description || '';
        dateInput.value = marker.createdDate || new Date().toISOString().split('T')[0];
        document.getElementById('markerIcon').value = marker.icon || 'fas fa-map-pin';
        document.getElementById('markerColor').value = marker.color || '#667eea';
        setActiveColor(marker.color || '#667eea');
        
        // 预选分类
        setTimeout(() => {
            const checkboxes = document.querySelectorAll('#categorySelector input[type="checkbox"]');
            checkboxes.forEach(checkbox => {
                checkbox.checked = marker.categories && marker.categories.includes(checkbox.value);
            });
        }, 100);
    } else {
        // 新建模式
        document.getElementById('markerIcon').value = 'fas fa-map-pin';
        document.getElementById('markerColor').value = '#667eea';
        setActiveColor('#667eea');
        
        // 默认选中当前分类
        setTimeout(() => {
            const checkboxes = document.querySelectorAll('#categorySelector input[type="checkbox"]');
            checkboxes.forEach(checkbox => {
                checkbox.checked = checkbox.value === currentCategory;
            });
        }, 100);
    }
    
    // 根据类型显示/隐藏图标选择
    iconGroup.style.display = type === 'icon' ? 'block' : 'none';
    
    updateCategorySelect();
    modal.style.display = 'block';
}

// 关闭模态框
function closeModal() {
    document.getElementById('markerModal').style.display = 'none';
    editingMarker = null;
}

// 处理标记表单提交
document.getElementById('markerForm').addEventListener('submit', function(e) {
    e.preventDefault();
    
    const title = document.getElementById('markerTitle').value;
    const description = document.getElementById('markerDescription').value;
    const createdDate = document.getElementById('markerDate').value;
    const icon = document.getElementById('markerIcon').value;
    const color = document.getElementById('markerColor').value;
    
    // 获取选中的分类
    const selectedCategories = [];
    const checkboxes = document.querySelectorAll('#categorySelector input[type="checkbox"]:checked');
    checkboxes.forEach(checkbox => {
        selectedCategories.push(checkbox.value);
    });
    
    // 如果没有选择分类，默认使用"默认"分类
    const categories = selectedCategories.length > 0 ? selectedCategories : ['默认'];
    
    if (editingMarker.id) {
        // 编辑现有标记
        updateMarker(editingMarker.id, { title, description, categories, icon, color, createdDate });
    } else {
        // 创建新标记
        createMarker(editingMarker.latlng, editingMarker.type, { title, description, categories, icon, color, createdDate });
    }
    
    closeModal();
});

// 创建标记 - 性能优化版本
function createMarker(latlng, type, data) {
    const markerId = Date.now().toString();
    let leafletMarker;
    const color = data.color || '#667eea';
    
    // 批量DOM操作优化
    const fragment = document.createDocumentFragment();
    
    if (type === 'text') {
        // 创建文字标记
        leafletMarker = L.marker(latlng, {
            icon: L.divIcon({
                className: 'text-marker',
                html: `<div style="background: white; padding: 5px 10px; border-radius: 15px; border: 2px solid ${color}; font-size: 12px; font-weight: bold; color: #333; white-space: nowrap; box-shadow: 0 2px 5px rgba(0,0,0,0.2);">${data.title}</div>`,
                iconSize: [null, null],
                iconAnchor: [0, 0]
            })
        });
    } else if (type === 'icon') {
        // 创建图标标记
        leafletMarker = L.marker(latlng, {
            icon: L.divIcon({
                className: 'icon-marker',
                html: `<div style="background: ${color}; color: white; width: 30px; height: 30px; border-radius: 50%; display: flex; align-items: center; justify-content: center; box-shadow: 0 2px 5px rgba(0,0,0,0.3);"><i class="${data.icon}" style="font-size: 14px;"></i></div>`,
                iconSize: [30, 30],
                iconAnchor: [15, 15]
            })
        });
    }
    
    if (leafletMarker) {
        // 添加到地图
        leafletMarker.addTo(drawingLayer);
        
        // 获取当前时间戳
        const currentTime = new Date().toISOString();
        const createdDate = data.createdDate || new Date().toISOString().split('T')[0];
        
        // 绑定点击事件显示信息
        leafletMarker.bindPopup(`
            <div style="min-width: 200px;">
                <h4 style="margin: 0 0 10px 0; color: #333;">${data.title}</h4>
                ${data.description ? `<p style="margin: 0 0 10px 0; color: #666;">${data.description}</p>` : ''}
                <div style="margin-bottom: 10px;">
                    ${data.categories.map(cat => 
                        `<span style="background: ${color}; color: white; padding: 2px 8px; border-radius: 10px; font-size: 11px; margin-right: 5px; display: inline-block;">${cat}</span>`
                    ).join('')}
                </div>
                <div style="margin-bottom: 10px; font-size: 11px; color: #888;">
                    创建时间: ${new Date(currentTime).toLocaleString('zh-CN')}
                </div>
                <div style="display: flex; justify-content: flex-end; gap: 5px;">
                    <button onclick="editMarker('${markerId}')" style="background: #28a745; color: white; border: none; padding: 5px 10px; border-radius: 3px; cursor: pointer; font-size: 11px;">编辑</button>
                    <button onclick="deleteMarker('${markerId}')" style="background: #dc3545; color: white; border: none; padding: 5px 10px; border-radius: 3px; cursor: pointer; font-size: 11px;">删除</button>
                </div>
            </div>
        `);
        
        // 保存标记数据
        const marker = {
            id: markerId,
            type: type,
            latlng: latlng,
            title: data.title,
            description: data.description,
            categories: Array.isArray(data.categories) ? data.categories : [data.category || '默认'],
            icon: data.icon,
            color: color,
            createdDate: createdDate,
            createdAt: currentTime, // ISO格式的完整时间戳
            updatedAt: currentTime, // 更新时间戳
            leafletMarker: leafletMarker
        };
        
        markers.push(marker);
        
        // 根据分类可见性设置标记显示状态
        const isVisible = marker.categories.some(cat => categoryVisibility[cat] !== false);
        if (!isVisible) {
            leafletMarker.setOpacity(0);
            if (leafletMarker.getElement()) {
                leafletMarker.getElement().style.pointerEvents = 'none';
            }
        }
        
        // 批量更新UI - 使用防抖优化
        debouncedUpdateUI();
        
        // 自动同步到服务器
        if (isServerSyncEnabled) {
            syncToServer();
        }
        
        console.log('标记创建成功:', marker);
    }
}

// 开始画线
let currentLine = null;
let linePoints = [];
let isDrawingLine = false;

function startDrawingLine(latlng) {
    if (!isDrawingLine) {
        // 开始新线条
        isDrawingLine = true;
        linePoints = [latlng];
        currentLine = L.polyline(linePoints, {
            color: '#667eea',
            weight: 3,
            opacity: 0.8
        }).addTo(drawingLayer);
        
        // 添加起始点标记
        const startMarker = L.circleMarker(latlng, {
            color: '#667eea',
            fillColor: '#667eea',
            fillOpacity: 0.8,
            radius: 4
        }).addTo(drawingLayer);
        
        // 保存起始点标记以便后续删除
        currentLine._startMarker = startMarker;
        
        // 添加临时提示
        map.on('mousemove', throttledUpdateLine);
        map.on('click', addLinePoint);
        map.on('dblclick', finishLine);
        map.on('contextmenu', cancelLine); // 右键取消
        
        // 更新地图光标
        document.getElementById('map').style.cursor = 'crosshair';
        
        // 显示提示信息
        showDrawingTip('画线模式：点击添加节点，双击完成，右键取消');
        
        console.log('开始画线模式');
    }
}

function addLinePoint(e) {
    if (isDrawingLine && currentLine) {
        // 阻止事件冒泡，避免触发其他点击事件
        L.DomEvent.stopPropagation(e);
        
        const latlng = e.latlng;
        linePoints.push(latlng);
        currentLine.setLatLngs(linePoints);
        
        // 添加节点标记
        const pointMarker = L.circleMarker(latlng, {
            color: '#667eea',
            fillColor: '#667eea',
            fillOpacity: 0.8,
            radius: 3
        }).addTo(drawingLayer);
        
        // 保存节点标记
        if (!currentLine._pointMarkers) {
            currentLine._pointMarkers = [];
        }
        currentLine._pointMarkers.push(pointMarker);
        
        console.log('添加线条节点:', latlng);
    }
}

function updateLine(e) {
    if (isDrawingLine && currentLine && linePoints.length > 0) {
        const tempPoints = [...linePoints, e.latlng];
        currentLine.setLatLngs(tempPoints);
    }
}

// 性能优化：使用节流优化updateLine函数
const throttledUpdateLine = throttle(updateLine, 16); // 约60fps

function finishLine(e) {
    if (isDrawingLine && currentLine && linePoints.length >= 2) {
        // 阻止事件冒泡
        L.DomEvent.stopPropagation(e);
        
        // 清理临时事件监听和状态
        cleanupLineDrawing();
        
        // 显示线条编辑对话框
        showLineModal(currentLine, linePoints);
        
        // 重置状态
        currentLine = null;
        linePoints = [];
        isDrawingLine = false;
    } else if (isDrawingLine && linePoints.length < 2) {
        // 如果点数不够，提示用户
        showDrawingTip('至少需要2个点才能完成线条，继续点击添加节点');
    }
}

function cancelLine(e) {
    if (isDrawingLine && currentLine) {
        // 阻止右键菜单
        L.DomEvent.preventDefault(e);
        L.DomEvent.stopPropagation(e);
        
        // 删除当前线条和所有标记
        drawingLayer.removeLayer(currentLine);
        if (currentLine._startMarker) {
            drawingLayer.removeLayer(currentLine._startMarker);
        }
        if (currentLine._pointMarkers) {
            currentLine._pointMarkers.forEach(marker => {
                drawingLayer.removeLayer(marker);
            });
        }
        
        // 清理状态
        cleanupLineDrawing();
        currentLine = null;
        linePoints = [];
        isDrawingLine = false;
        
        // 显示取消提示
        showDrawingTip('画线已取消');
        setTimeout(hideDrawingTip, 2000);
        
        console.log('画线已取消');
    }
}

function cleanupLineDrawing() {
    // 移除事件监听
    map.off('mousemove', throttledUpdateLine);
    map.off('click', addLinePoint);
    map.off('dblclick', finishLine);
    map.off('contextmenu', cancelLine);
    
    // 恢复地图光标
    document.getElementById('map').style.cursor = '';
    
    // 隐藏提示
    hideDrawingTip();
}

// 开始画圈
function startDrawingCircle(latlng) {
    // 创建一个默认半径的圆
    const circle = L.circle(latlng, {
        color: '#667eea',
        fillColor: '#667eea',
        fillOpacity: 0.2,
        radius: 50 // 默认半径，可以根据需要调整
    }).addTo(drawingLayer);
    
    // 显示圆形编辑对话框
    showCircleModal(circle, latlng);
}

// 显示线条编辑模态框
function showLineModal(line, points) {
    // 清理节点标记
    if (line._startMarker) {
        drawingLayer.removeLayer(line._startMarker);
    }
    if (line._pointMarkers) {
        line._pointMarkers.forEach(marker => {
            drawingLayer.removeLayer(marker);
        });
    }
    
    const title = prompt('请输入线条标题:', '新线条');
    const description = prompt('请输入线条描述:', '');
    const colorInput = prompt('请选择线条颜色 (输入颜色代码，如 #e74c3c):', '#667eea');
    
    if (title) {
        const markerId = Date.now().toString();
        const color = colorInput || '#667eea';
        
        // 更新线条颜色
        line.setStyle({ color: color });
        
        // 绑定弹出框
        line.bindPopup(`
            <div style="min-width: 200px;">
                <h4 style="margin: 0 0 10px 0; color: #333;">${title}</h4>
                ${description ? `<p style="margin: 0 0 10px 0; color: #666;">${description}</p>` : ''}
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <span style="background: ${color}; color: white; padding: 2px 8px; border-radius: 10px; font-size: 11px;">${currentCategory}</span>
                    <button onclick="deleteMarker('${markerId}')" style="background: #dc3545; color: white; border: none; padding: 5px 10px; border-radius: 3px; cursor: pointer; font-size: 11px;">删除</button>
                </div>
            </div>
        `);
        
        // 保存线条数据
        const marker = {
            id: markerId,
            type: 'line',
            points: points,
            title: title,
            description: description,
            category: currentCategory,
            color: color,
            leafletMarker: line
        };
        
        markers.push(marker);
        updateMarkersList();
        saveToLocalStorage();
        
        // 显示完成提示
        showDrawingTip('线条创建成功！');
        setTimeout(hideDrawingTip, 2000);
    } else {
        // 如果用户取消，删除线条
        drawingLayer.removeLayer(line);
        showDrawingTip('线条创建已取消');
        setTimeout(hideDrawingTip, 2000);
    }
}

// 显示圆形编辑模态框
function showCircleModal(circle, center) {
    const title = prompt('请输入圆形区域标题:', '新区域');
    const description = prompt('请输入区域描述:', '');
    const radiusInput = prompt('请输入半径(米):', '50');
    const colorInput = prompt('请选择圆形颜色 (输入颜色代码，如 #2ecc71):', '#667eea');
    
    if (title && radiusInput) {
        const radius = parseFloat(radiusInput) || 50;
        const color = colorInput || '#667eea';
        
        circle.setRadius(radius);
        circle.setStyle({ 
            color: color, 
            fillColor: color 
        });
        
        const markerId = Date.now().toString();
        
        // 绑定弹出框
        circle.bindPopup(`
            <div style="min-width: 200px;">
                <h4 style="margin: 0 0 10px 0; color: #333;">${title}</h4>
                ${description ? `<p style="margin: 0 0 10px 0; color: #666;">${description}</p>` : ''}
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <span style="background: ${color}; color: white; padding: 2px 8px; border-radius: 10px; font-size: 11px;">${currentCategory}</span>
                    <button onclick="deleteMarker('${markerId}')" style="background: #dc3545; color: white; border: none; padding: 5px 10px; border-radius: 3px; cursor: pointer; font-size: 11px;">删除</button>
                </div>
            </div>
        `);
        
        // 保存圆形数据
        const marker = {
            id: markerId,
            type: 'circle',
            center: center,
            radius: radius,
            title: title,
            description: description,
            category: currentCategory,
            color: color,
            leafletMarker: circle
        };
        
        markers.push(marker);
        updateMarkersList();
        saveToLocalStorage();
    } else {
        // 如果用户取消，删除圆形
        drawingLayer.removeLayer(circle);
    }
}

// 编辑标记
function editMarker(markerId) {
    const marker = markers.find(m => m.id === markerId);
    if (marker && (marker.type === 'text' || marker.type === 'icon')) {
        showMarkerModal(marker.latlng, marker.type, marker);
    }
}

// 更新标记
function updateMarker(markerId, data) {
    const marker = markers.find(m => m.id === markerId);
    if (!marker) return;
    
    // 更新标记数据
    marker.title = data.title;
    marker.description = data.description;
    marker.categories = data.categories || ['默认']; // 更新为多分类
    marker.color = data.color || '#667eea';
    if (data.icon) marker.icon = data.icon;
    
    // 重新创建标记显示
    drawingLayer.removeLayer(marker.leafletMarker);
    
    let leafletMarker;
    if (marker.type === 'text') {
        leafletMarker = L.marker(marker.latlng, {
            icon: L.divIcon({
                className: 'text-marker',
                html: `<div style="background: white; padding: 5px 10px; border-radius: 15px; border: 2px solid ${marker.color}; font-size: 12px; font-weight: bold; color: #333; white-space: nowrap; box-shadow: 0 2px 5px rgba(0,0,0,0.2);">${data.title}</div>`,
                iconSize: [null, null],
                iconAnchor: [0, 0]
            })
        });
    } else if (marker.type === 'icon') {
        leafletMarker = L.marker(marker.latlng, {
            icon: L.divIcon({
                className: 'icon-marker',
                html: `<div style="background: ${marker.color}; color: white; width: 30px; height: 30px; border-radius: 50%; display: flex; align-items: center; justify-content: center; box-shadow: 0 2px 5px rgba(0,0,0,0.3);"><i class="${data.icon}" style="font-size: 14px;"></i></div>`,
                iconSize: [30, 30],
                iconAnchor: [15, 15]
            })
        });
    }
    
    leafletMarker.addTo(drawingLayer);
    leafletMarker.bindPopup(`
        <div style="min-width: 200px;">
            <h4 style="margin: 0 0 10px 0; color: #333;">${data.title}</h4>
            ${data.description ? `<p style="margin: 0 0 10px 0; color: #666;">${data.description}</p>` : ''}
            <div style="margin-bottom: 10px;">
                ${marker.categories.map(cat => 
                    `<span style="background: ${marker.color}; color: white; padding: 2px 8px; border-radius: 10px; font-size: 11px; margin-right: 5px; display: inline-block;">${cat}</span>`
                ).join('')}
            </div>
            <div style="display: flex; justify-content: flex-end; gap: 5px;">
                <button onclick="editMarker('${marker.id}')" style="background: #28a745; color: white; border: none; padding: 5px 10px; border-radius: 3px; cursor: pointer; font-size: 11px;">编辑</button>
                <button onclick="deleteMarker('${marker.id}')" style="background: #dc3545; color: white; border: none; padding: 5px 10px; border-radius: 3px; cursor: pointer; font-size: 11px;">删除</button>
            </div>
        </div>
    `);
    
    marker.leafletMarker = leafletMarker;
    
    updateMarkersList();
    saveToLocalStorage();
    
    // 自动同步到服务器
    syncToServer();
}

// 删除标记
function deleteMarker(markerId) {
    if (confirm('确定要删除这个标记吗？')) {
        const markerIndex = markers.findIndex(m => m.id === markerId);
        if (markerIndex !== -1) {
            const marker = markers[markerIndex];
            drawingLayer.removeLayer(marker.leafletMarker);
            markers.splice(markerIndex, 1);
            updateMarkersList();
            saveToLocalStorage();
            
            // 同步删除操作到服务器
            syncToServer();
        }
    }
}

// 工具按钮事件处理
document.querySelectorAll('.tool-btn').forEach(btn => {
    btn.addEventListener('click', function() {
        // 如果正在画线，先取消当前画线
        if (isDrawingLine) {
            cancelLine({ preventDefault: () => {}, stopPropagation: () => {} });
        }
        
        // 移除所有活动状态
        document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
        
        // 设置当前工具
        const tool = this.dataset.tool;
        if (currentTool === tool) {
            // 如果点击的是当前工具，则取消选择
            currentTool = null;
            hideDrawingTip();
        } else {
            // 选择新工具
            currentTool = tool;
            this.classList.add('active');
            
            // 显示工具提示
            showToolTip(tool);
        }
        
        console.log('当前工具:', currentTool);
    });
});

// 显示工具提示
function showToolTip(tool) {
    const tips = {
        'text': '文字标记模式：点击地图添加文字标记',
        'icon': '图标标记模式：点击地图添加图标标记',
        'line': '画线模式：点击开始画线，继续点击添加节点，双击完成',
        'circle': '画圈模式：点击地图添加圆形区域'
    };
    
    if (tips[tool]) {
        showDrawingTip(tips[tool]);
        setTimeout(hideDrawingTip, 3000);
    }
}

// 显示绘图提示
function showDrawingTip(message) {
    const tip = document.getElementById('drawingTip');
    tip.textContent = message;
    tip.classList.add('show');
}

// 隐藏绘图提示
function hideDrawingTip() {
    const tip = document.getElementById('drawingTip');
    tip.classList.remove('show');
}

// 分类颜色映射
let categoryColors = {};

// 预定义的颜色数组
const predefinedColors = [
    '#667eea', '#e74c3c', '#2ecc71', '#f39c12', 
    '#9b59b6', '#1abc9c', '#34495e', '#e67e22',
    '#3498db', '#e91e63', '#4caf50', '#ff9800',
    '#795548', '#607d8b', '#ff5722', '#8bc34a'
];

// 获取分类颜色
function getCategoryColor(category) {
    if (!categoryColors[category]) {
        // 为新分类分配颜色
        const usedColors = Object.values(categoryColors);
        const availableColors = predefinedColors.filter(color => !usedColors.includes(color));
        
        if (availableColors.length > 0) {
            categoryColors[category] = availableColors[0];
        } else {
            // 如果预定义颜色用完了，生成随机颜色
            categoryColors[category] = generateRandomColor();
        }
    }
    return categoryColors[category];
}

// 生成随机颜色
function generateRandomColor() {
    const hue = Math.floor(Math.random() * 360);
    const saturation = 60 + Math.floor(Math.random() * 30); // 60-90%
    const lightness = 45 + Math.floor(Math.random() * 20);  // 45-65%
    return `hsl(${hue}, ${saturation}%, ${lightness}%)`;
}

// 分类可见性状态
// let categoryVisibility = {}; // 已在全局变量中声明，此处删除重复声明

// 初始化分类可见性
function initializeCategoryVisibility() {
    categories.forEach(category => {
        if (!(category in categoryVisibility)) {
            categoryVisibility[category] = true;
        }
    });
}

// 切换分类可见性
// 全部显示/隐藏分类切换
function toggleAllCategories() {
    const toggleBtn = document.getElementById('toggleAllBtn');
    const allVisible = categories.every(cat => categoryVisibility[cat] !== false);
    
    if (allVisible) {
        // 全部隐藏
        categories.forEach(cat => {
            categoryVisibility[cat] = false;
        });
        toggleBtn.innerHTML = '<i class="fas fa-eye-slash"></i> 全部隐藏';
        toggleBtn.classList.add('active');
    } else {
        // 全部显示
        categories.forEach(cat => {
            categoryVisibility[cat] = true;
        });
        toggleBtn.innerHTML = '<i class="fas fa-eye"></i> 全部显示';
        toggleBtn.classList.remove('active');
    }
    
    updateCategoryList();
    updateMarkersVisibility();
    saveToStorage();
}

// 仅显示选中的分类
function showOnlySelectedCategories() {
    const selectedCategories = [];
    
    // 收集当前选中的分类
    document.querySelectorAll('.category-item.active').forEach(item => {
        selectedCategories.push(item.dataset.category);
    });
    
    if (selectedCategories.length === 0) {
        alert('请先选择要显示的分类');
        return;
    }
    
    // 隐藏所有分类
    categories.forEach(cat => {
        categoryVisibility[cat] = false;
    });
    
    // 仅显示选中的分类
    selectedCategories.forEach(cat => {
        categoryVisibility[cat] = true;
    });
    
    updateCategoryList();
    updateMarkersVisibility();
    saveToStorage();
}

// 更新全部显示/隐藏按钮状态
function updateToggleAllButton() {
    const toggleBtn = document.getElementById('toggleAllBtn');
    const allVisible = categories.every(cat => categoryVisibility[cat] !== false);
    const allHidden = categories.every(cat => categoryVisibility[cat] === false);
    
    if (allHidden) {
        toggleBtn.innerHTML = '<i class="fas fa-eye"></i> 全部显示';
        toggleBtn.classList.remove('active');
    } else if (allVisible) {
        toggleBtn.innerHTML = '<i class="fas fa-eye-slash"></i> 全部隐藏';
        toggleBtn.classList.add('active');
    } else {
        toggleBtn.innerHTML = '<i class="fas fa-eye"></i> 部分显示';
        toggleBtn.classList.remove('active');
    }
}

function toggleCategoryVisibility(categoryName) {
    categoryVisibility[categoryName] = !categoryVisibility[categoryName];
    updateCategoryList();
    updateMarkersVisibility();
    updateToggleAllButton(); // 更新全部显示/隐藏按钮状态
    saveToStorage();
}

// 更新标记可见性
function updateMarkersVisibility() {
    markers.forEach(marker => {
        // 支持多分类：如果标记的任何一个分类是可见的，则标记可见
        const isCategoryVisible = marker.categories.some(cat => categoryVisibility[cat] !== false);
        
        // 检查日期筛选
        const isInDateRange = isMarkerInDateRange(marker);
        
        // 标记只有在分类可见且在日期范围内时才显示
        const isVisible = isCategoryVisible && isInDateRange;
        
        if (marker.leafletMarker) {
            if (isVisible) {
                marker.leafletMarker.setOpacity(1);
                if (marker.leafletMarker.getElement()) {
                    marker.leafletMarker.getElement().style.pointerEvents = 'auto';
                }
            } else {
                marker.leafletMarker.setOpacity(0);
                if (marker.leafletMarker.getElement()) {
                    marker.leafletMarker.getElement().style.pointerEvents = 'none';
                }
            }
        }
    });
}

// 分类管理
function addCategory() {
    const input = document.getElementById('categoryInput');
    const categoryName = input.value.trim();
    
    if (categoryName && !categories.includes(categoryName)) {
        categories.push(categoryName);
        // 初始化新分类为可见状态
        categoryVisibility[categoryName] = true;
        updateCategoryList();
        updateCategorySelect();
        input.value = '';
        saveToLocalStorage();
    }
}

function deleteCategory(categoryName) {
    if (categoryName === '默认') {
        alert('默认分类不能删除');
        return;
    }
    
    if (confirm(`确定要删除分类"${categoryName}"吗？`)) {
        categories = categories.filter(c => c !== categoryName);
        
        // 清理分类可见性状态
        delete categoryVisibility[categoryName];
        
        // 将该分类的标记移动到默认分类
        markers.forEach(marker => {
            if (marker.category === categoryName) {
                marker.category = '默认';
            }
        });
        
        updateCategoryList();
        updateCategorySelect();
        updateMarkersList();
        saveToLocalStorage();
    }
}

function selectCategory(categoryName) {
    currentCategory = categoryName;
    updateCategoryList();
}

function updateCategoryList() {
    const categoryList = document.getElementById('categoryList');
    
    // 使用DocumentFragment优化DOM操作
    const fragment = document.createDocumentFragment();
    
    categories.forEach(category => {
        const item = document.createElement('div');
        const isVisible = categoryVisibility[category] !== false;
        const isActive = category === currentCategory;
        
        item.className = `category-item ${isActive ? 'active' : ''} ${!isVisible ? 'hidden' : ''}`;
        item.dataset.category = category;
        
        const visibilityIcon = isVisible ? 'fas fa-eye' : 'fas fa-eye-slash';
        const deleteButton = category !== '默认' ? 
            `<button class="delete-btn" onclick="deleteCategory('${category}')"><i class="fas fa-times"></i></button>` : '';
        
        item.innerHTML = `
            <span>${category}</span>
            <div>
                <button class="visibility-btn" data-category="${category}" title="${isVisible ? '隐藏' : '显示'}分类">
                    <i class="${visibilityIcon}"></i>
                </button>
                ${deleteButton}
            </div>
        `;
        
        // 使用事件委托而不是内联事件
        item.addEventListener('click', (e) => {
            if (e.target.closest('.delete-btn')) {
                deleteCategory(category);
            } else if (e.target.closest('.visibility-btn')) {
                toggleCategoryVisibility(category);
            } else {
                selectCategory(category);
            }
        });
        
        fragment.appendChild(item);
    });
    
    // 一次性更新DOM
    categoryList.innerHTML = '';
    categoryList.appendChild(fragment);
    
    // 更新全部显示/隐藏按钮状态
    updateToggleAllButton();
}

function updateCategorySelect() {
    const selector = document.getElementById('categorySelector');
    if (!selector) return;
    
    selector.innerHTML = '';
    
    categories.forEach(category => {
        const categoryColor = getCategoryColor(category);
        const checkboxItem = document.createElement('div');
        checkboxItem.className = 'category-checkbox-item';
        checkboxItem.style.setProperty('--category-color', categoryColor);
        checkboxItem.innerHTML = `
            <input type="checkbox" id="cat_${category}" value="${category}">
            <label for="cat_${category}">
                <span class="category-color-indicator" style="background-color: ${categoryColor}"></span>
                ${category}
            </label>
        `;
        
        // 添加点击事件来切换选中状态
        checkboxItem.addEventListener('click', function(e) {
            if (e.target.type !== 'checkbox') {
                const checkbox = checkboxItem.querySelector('input[type="checkbox"]');
                checkbox.checked = !checkbox.checked;
            }
            
            // 更新视觉状态
            updateCheckboxItemVisual(checkboxItem);
        });
        
        // 监听复选框变化
        const checkbox = checkboxItem.querySelector('input[type="checkbox"]');
        checkbox.addEventListener('change', function() {
            updateCheckboxItemVisual(checkboxItem);
        });
        
        selector.appendChild(checkboxItem);
    });
}

function updateCheckboxItemVisual(checkboxItem) {
    const checkbox = checkboxItem.querySelector('input[type="checkbox"]');
    const categoryColor = checkboxItem.style.getPropertyValue('--category-color');
    
    if (checkbox.checked) {
        checkboxItem.classList.add('selected');
        checkboxItem.style.background = `linear-gradient(135deg, ${categoryColor} 0%, ${adjustColorBrightness(categoryColor, -20)} 100%)`;
        checkboxItem.style.borderColor = categoryColor;
        checkboxItem.style.color = 'white';
        checkboxItem.style.boxShadow = `0 3px 12px ${categoryColor}40`;
    } else {
        checkboxItem.classList.remove('selected');
        checkboxItem.style.background = 'white';
        checkboxItem.style.borderColor = '#e8ecef';
        checkboxItem.style.color = '#333';
        checkboxItem.style.boxShadow = 'none';
    }
}

// 调整颜色亮度的辅助函数
function adjustColorBrightness(color, percent) {
    const num = parseInt(color.replace("#", ""), 16);
    const amt = Math.round(2.55 * percent);
    const R = (num >> 16) + amt;
    const G = (num >> 8 & 0x00FF) + amt;
    const B = (num & 0x0000FF) + amt;
    return "#" + (0x1000000 + (R < 255 ? R < 1 ? 0 : R : 255) * 0x10000 +
        (G < 255 ? G < 1 ? 0 : G : 255) * 0x100 +
        (B < 255 ? B < 1 ? 0 : B : 255)).toString(16).slice(1);
}

// 更新标记列表 - 性能优化版本
// 优化的标记列表更新函数
function updateMarkersList() {
    const markersList = document.getElementById('markersList');
    
    // 如果没有标记，直接清空
    if (markers.length === 0) {
        markersList.innerHTML = '<div style="text-align: center; color: #999; padding: 20px;">暂无标记</div>';
        return;
    }
    
    // 筛选符合条件的标记
    const filteredMarkers = markers.filter(marker => {
        // 检查分类可见性
        const isCategoryVisible = marker.categories.some(cat => categoryVisibility[cat] !== false);
        // 检查日期筛选
        const isInDateRange = isMarkerInDateRange(marker);
        return isCategoryVisible && isInDateRange;
    });
    
    // 如果没有符合条件的标记
    if (filteredMarkers.length === 0) {
        markersList.innerHTML = '<div style="text-align: center; color: #999; padding: 20px;">没有符合筛选条件的标记</div>';
        return;
    }
    
    // 使用DocumentFragment减少DOM重排
    const fragment = document.createDocumentFragment();
    
    // 批量创建DOM元素
    filteredMarkers.forEach(marker => {
        const item = document.createElement('div');
        item.className = 'marker-item';
        item.dataset.markerId = marker.id; // 添加数据属性便于查找
        
        // 格式化创建日期
        const createdDateStr = marker.createdDate ? 
            new Date(marker.createdDate).toLocaleDateString('zh-CN') : '';
        
        // 使用模板字符串一次性设置innerHTML
        item.innerHTML = `
            <div class="marker-info">
                <div class="marker-title">${escapeHtml(marker.title)}</div>
                <div class="marker-category">${marker.categories ? 
                    marker.categories.map(cat => {
                        const color = getCategoryColor(cat);
                        return `<span class="category-tag" style="background: linear-gradient(135deg, ${color} 0%, ${adjustColorBrightness(color, -20)} 100%); color: white;">${cat}</span>`;
                    }).join('') : 
                    (marker.category ? 
                        `<span class="category-tag" style="background: linear-gradient(135deg, ${getCategoryColor(marker.category)} 0%, ${adjustColorBrightness(getCategoryColor(marker.category), -20)} 100%); color: white;">${marker.category}</span>` : 
                        `<span class="category-tag" style="background: linear-gradient(135deg, ${getCategoryColor('默认')} 0%, ${adjustColorBrightness(getCategoryColor('默认'), -20)} 100%); color: white;">默认</span>`
                    )
                } - ${getTypeLabel(marker.type)}${createdDateStr ? ` - ${createdDateStr}` : ''}</div>
            </div>
            <div class="marker-actions">
                ${marker.type === 'text' || marker.type === 'icon' ? `<button onclick="editMarker('${marker.id}')" title="编辑"><i class="fas fa-edit"></i></button>` : ''}
                <button onclick="deleteMarker('${marker.id}')" title="删除"><i class="fas fa-trash"></i></button>
                <button onclick="zoomToMarker('${marker.id}')" title="定位"><i class="fas fa-crosshairs"></i></button>
            </div>
        `;
        fragment.appendChild(item);
    });
    
    // 一次性更新DOM
    markersList.innerHTML = '';
    markersList.appendChild(fragment);
}

// HTML转义函数，防止XSS攻击
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function getTypeLabel(type) {
    const labels = {
        'text': '文字',
        'icon': '图标',
        'line': '线条',
        'circle': '圆形'
    };
    return labels[type] || type;
}

// 定位到标记
function zoomToMarker(markerId) {
    const marker = markers.find(m => m.id === markerId);
    if (marker) {
        if (marker.type === 'line') {
            map.fitBounds(marker.leafletMarker.getBounds());
        } else if (marker.type === 'circle') {
            map.setView(marker.center, map.getZoom());
        } else {
            map.setView(marker.latlng, map.getZoom());
        }
        marker.leafletMarker.openPopup();
    }
}

// 本地存储功能 - 性能优化版本
let saveTimeout = null;

// 防抖保存函数，避免频繁保存
const debouncedSave = debounce(() => {
    const data = {
        markers: markers.map(marker => ({
            id: marker.id,
            type: marker.type,
            latlng: marker.latlng,
            points: marker.points,
            center: marker.center,
            radius: marker.radius,
            title: marker.title,
            description: marker.description,
            category: marker.category,
            icon: marker.icon,
            color: marker.color
        })),
        categories: categories
    };
    
    try {
        localStorage.setItem('mapMarkers', JSON.stringify(data));
        console.log('数据已保存到本地存储');
    } catch (error) {
        console.error('保存到本地存储失败:', error);
    }
}, 500); // 500ms防抖

function saveToLocalStorage() {
    debouncedSave();
}

function loadFromLocalStorage() {
    const data = localStorage.getItem('mapMarkers');
    if (data) {
        try {
            const parsed = JSON.parse(data);
            
            // 恢复分类
            if (parsed.categories) {
                categories = parsed.categories;
                updateCategoryList();
                updateCategorySelect();
            }
            
            // 恢复标记
            if (parsed.markers) {
                parsed.markers.forEach(markerData => {
                    restoreMarker(markerData);
                });
                updateMarkersList();
            }
            
            console.log('从本地存储加载数据成功');
        } catch (error) {
            console.error('加载本地存储数据失败:', error);
        }
    }
}

function restoreMarker(markerData) {
    let leafletMarker;
    const color = markerData.color || '#667eea';
    
    switch(markerData.type) {
        case 'text':
            leafletMarker = L.marker(markerData.latlng, {
                icon: L.divIcon({
                    className: 'text-marker',
                    html: `<div style="background: white; padding: 5px 10px; border-radius: 15px; border: 2px solid ${color}; font-size: 12px; font-weight: bold; color: #333; white-space: nowrap; box-shadow: 0 2px 5px rgba(0,0,0,0.2);">${markerData.title}</div>`,
                    iconSize: [null, null],
                    iconAnchor: [0, 0]
                })
            });
            break;
            
        case 'icon':
            leafletMarker = L.marker(markerData.latlng, {
                icon: L.divIcon({
                    className: 'icon-marker',
                    html: `<div style="background: ${color}; color: white; width: 30px; height: 30px; border-radius: 50%; display: flex; align-items: center; justify-content: center; box-shadow: 0 2px 5px rgba(0,0,0,0.3);"><i class="${markerData.icon}" style="font-size: 14px;"></i></div>`,
                    iconSize: [30, 30],
                    iconAnchor: [15, 15]
                })
            });
            break;
            
        case 'line':
            leafletMarker = L.polyline(markerData.points, {
                color: color,
                weight: 3,
                opacity: 0.8
            });
            break;
            
        case 'circle':
            leafletMarker = L.circle(markerData.center, {
                color: color,
                fillColor: color,
                fillOpacity: 0.2,
                radius: markerData.radius
            });
            break;
    }
    
    if (leafletMarker) {
        leafletMarker.addTo(drawingLayer);
        
        // 绑定弹出框
        const createdTime = markerData.createdAt ? 
            new Date(markerData.createdAt).toLocaleString('zh-CN') : 
            (markerData.createdDate ? new Date(markerData.createdDate + 'T00:00:00').toLocaleString('zh-CN') : '未知');
            
        leafletMarker.bindPopup(`
            <div style="min-width: 200px;">
                <h4 style="margin: 0 0 10px 0; color: #333;">${markerData.title}</h4>
                ${markerData.description ? `<p style="margin: 0 0 10px 0; color: #666;">${markerData.description}</p>` : ''}
                <div style="margin-bottom: 10px;">
                    ${(markerData.categories || [markerData.category || '默认']).map(cat => 
                        `<span style="background: ${color}; color: white; padding: 2px 8px; border-radius: 10px; font-size: 11px; margin-right: 5px; display: inline-block;">${cat}</span>`
                    ).join('')}
                </div>
                <div style="margin-bottom: 10px; font-size: 11px; color: #888;">
                    创建时间: ${createdTime}
                </div>
                <div style="display: flex; justify-content: flex-end; gap: 5px;">
                    ${markerData.type === 'text' || markerData.type === 'icon' ? `<button onclick="editMarker('${markerData.id}')" style="background: #28a745; color: white; border: none; padding: 5px 10px; border-radius: 3px; cursor: pointer; font-size: 11px;">编辑</button>` : ''}
                    <button onclick="deleteMarker('${markerData.id}')" style="background: #dc3545; color: white; border: none; padding: 5px 10px; border-radius: 3px; cursor: pointer; font-size: 11px;">删除</button>
                </div>
            </div>
        `);
        
        // 重建标记对象，确保支持多分类和时间戳
        const currentTime = new Date().toISOString();
        const marker = {
            ...markerData,
            color: color,
            leafletMarker: leafletMarker,
            // 确保categories字段存在
            categories: markerData.categories || [markerData.category || '默认'],
            // 确保时间戳字段存在
            createdDate: markerData.createdDate || new Date().toISOString().split('T')[0],
            createdAt: markerData.createdAt || (markerData.createdDate ? new Date(markerData.createdDate + 'T00:00:00').toISOString() : currentTime),
            updatedAt: markerData.updatedAt || markerData.createdAt || currentTime
        };
        
        markers.push(marker);
    }
}

// ==================== 服务器同步功能 ====================

// 检查服务器连接
async function checkServerConnection() {
    try {
        const response = await fetch(API_BASE_URL, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json',
            }
        });
        return response.ok;
    } catch (error) {
        console.warn('服务器连接失败，将使用本地存储模式:', error);
        return false;
    }
}

// 从服务器加载标记数据
async function loadFromServer() {
    if (!isServerSyncEnabled) {
        const canConnect = await checkServerConnection();
        if (!canConnect) {
            console.log('服务器连接不可用，使用本地存储');
            return false;
        }

        console.log('重新建立服务器连接，恢复服务器同步');
        isServerSyncEnabled = true;
    }
    
    try {
        showDrawingTip('正在从服务器加载标记...');
        
        const response = await fetch(API_BASE_URL, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json',
            }
        });
        
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        
        const serverData = await response.json();
        
        if (serverData.markers && Array.isArray(serverData.markers)) {
            // 清除现有标记
            clearAllMarkers();
            
            // 加载分类
            if (serverData.categories && Array.isArray(serverData.categories)) {
                categories = serverData.categories;
                updateCategoryList();
                updateCategorySelect();
            }
            
            // 加载分类可见性状态
            if (serverData.categoryVisibility) {
                categoryVisibility = serverData.categoryVisibility;
                updateCategoryList(); // 重新更新以应用可见性状态
            }
            
            // 加载标记
            let loadCount = 0;
            serverData.markers.forEach(markerData => {
                try {
                    restoreMarker(markerData);
                    loadCount++;
                } catch (error) {
                    console.error('恢复标记失败:', error, markerData);
                }
            });
            
            updateMarkersList();
            
            // 同步到本地存储作为备份
            saveToLocalStorage();
            
            const lastUpdate = serverData.lastUpdate ? 
                new Date(serverData.lastUpdate).toLocaleString() : '未知';
            
            showDrawingTip(`已从服务器加载 ${loadCount} 个标记（更新时间：${lastUpdate}）`);
            setTimeout(hideDrawingTip, 4000);
            
            console.log('从服务器加载标记成功:', loadCount);
            return true;
        }
        
        return false;
    } catch (error) {
        console.error('从服务器加载失败:', error);
        showDrawingTip('服务器连接失败，使用本地数据');
        setTimeout(hideDrawingTip, 3000);
        isServerSyncEnabled = false;
        return false;
    }
}

// 同步标记到服务器
async function syncToServer() {
    if (!isServerSyncEnabled) {
        const canConnect = await checkServerConnection();
        if (!canConnect) {
            console.log('服务器同步不可用，取消同步');
            return false;
        }

        console.log('重新启用服务器同步');
        isServerSyncEnabled = true;
    }
    
    try {
        const syncData = {
            markers: markers.map(marker => ({
                id: marker.id,
                type: marker.type,
                latlng: marker.latlng,
                points: marker.points,
                center: marker.center,
                radius: marker.radius,
                title: marker.title,
                description: marker.description,
                categories: marker.categories || [marker.category || '默认'], // 使用多分类
                icon: marker.icon,
                color: marker.color,
                createdDate: marker.createdDate,
                createdAt: marker.createdAt,
                updatedAt: new Date().toISOString() // 更新时间戳
            })),
            categories: categories,
            categoryVisibility: categoryVisibility,
            clientTime: new Date().toISOString()
        };
        
        console.log('正在同步到服务器...', syncData);
        
        const response = await fetch(API_BASE_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(syncData)
        });
        
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        
        const result = await response.json();
        
        if (result.success) {
            console.log('同步到服务器成功:', result);
            lastServerSync = new Date().toISOString();
            showDrawingTip(`已同步 ${result.markerCount} 个标记到服务器`);
            setTimeout(hideDrawingTip, 2000);
            return true;
        } else {
            throw new Error(result.error || '同步失败');
        }
        
    } catch (error) {
        console.error('同步到服务器失败:', error);
        showDrawingTip('同步到服务器失败: ' + error.message);
        setTimeout(hideDrawingTip, 3000);
        
        // 如果是网络错误，暂时禁用服务器同步
        if (error.message.includes('fetch') || error.message.includes('HTTP')) {
            isServerSyncEnabled = false;
            console.warn('服务器同步已暂时禁用');
        }
        
        return false;
    }
}

// 更新云同步功能以使用服务器
async function syncToCloud() {
    const serverSyncSuccess = await syncToServer();
    
    if (!serverSyncSuccess) {
        // 服务器同步失败，回退到本地同步
        if (markers.length === 0) {
            alert('没有标记数据可以同步！');
            return;
        }
        
        const syncData = {
            version: '1.0',
            syncTime: new Date().toISOString(),
            markers: markers.map(marker => ({
                id: marker.id,
                type: marker.type,
                latlng: marker.latlng,
                points: marker.points,
                center: marker.center,
                radius: marker.radius,
                title: marker.title,
                description: marker.description,
                category: marker.category,
                icon: marker.icon,
                color: marker.color
            })),
            categories: categories
        };
        
        try {
            localStorage.setItem(CLOUD_STORAGE_KEY, JSON.stringify(syncData));
            
            if (typeof(Storage) !== "undefined") {
                sessionStorage.setItem(CLOUD_STORAGE_KEY, JSON.stringify(syncData));
            }
            
            showDrawingTip(`已同步 ${markers.length} 个标记到本地云端`);
            setTimeout(hideDrawingTip, 2000);
            
            console.log('标记已同步到本地云端');
        } catch (error) {
            alert('本地同步失败：' + error.message);
            console.error('本地同步错误:', error);
        }
    }
}

// 更新从云端加载功能
async function loadFromCloud() {
    // 首先尝试从服务器加载
    const serverLoadSuccess = await loadFromServer();
    
    if (!serverLoadSuccess) {
        // 服务器加载失败，回退到本地加载
        try {
            let cloudData = sessionStorage.getItem(CLOUD_STORAGE_KEY);
            
            if (!cloudData) {
                cloudData = localStorage.getItem(CLOUD_STORAGE_KEY);
            }
            
            if (!cloudData) {
                alert('本地和服务器都没有找到标记数据！');
                return;
            }
            
            const importData = JSON.parse(cloudData);
            
            if (!importData.markers || !Array.isArray(importData.markers)) {
                throw new Error('本地数据格式无效');
            }
            
            const syncTime = importData.syncTime ? new Date(importData.syncTime).toLocaleString() : '未知';
            const confirmMsg = `发现本地数据（同步时间：${syncTime}）\n包含 ${importData.markers.length} 个标记，是否加载？\n注意：这将覆盖当前所有标记！`;
            
            if (!confirm(confirmMsg)) {
                return;
            }
            
            clearAllMarkers();
            
            if (importData.categories && Array.isArray(importData.categories)) {
                categories = importData.categories;
                updateCategoryList();
                updateCategorySelect();
            }
            
            let importCount = 0;
            importData.markers.forEach(markerData => {
                try {
                    restoreMarker(markerData);
                    importCount++;
                } catch (error) {
                    console.error('加载本地标记失败:', error);
                }
            });
            
            updateMarkersList();
            saveToLocalStorage();
            
            showDrawingTip(`成功从本地加载 ${importCount} 个标记`);
            setTimeout(hideDrawingTip, 3000);
            
        } catch (error) {
            alert('从本地加载失败：' + error.message);
            console.error('本地加载错误:', error);
        }
    }
}

// 清除所有标记
function clearAllMarkers() {
    markers.forEach(marker => {
        if (marker.leafletMarker) {
            drawingLayer.removeLayer(marker.leafletMarker);
        }
    });
    markers = [];
}

// 生成分享链接
function shareMarkers() {
    if (markers.length === 0) {
        alert('没有标记数据可以分享！');
        return;
    }
    
    const uniqueCategories = Array.from(new Set(categories));
    const visibilitySnapshot = {};

    uniqueCategories.forEach(category => {
        visibilitySnapshot[category] = categoryVisibility[category] !== false;
    });

    const shareData = {
        version: '1.1',
        generatedAt: new Date().toISOString(),
        markers: markers.map(marker => {
            const markerCategories = Array.isArray(marker.categories) && marker.categories.length > 0
                ? marker.categories
                : (marker.category ? [marker.category] : ['默认']);

            return {
                id: marker.id,
                type: marker.type,
                latlng: marker.latlng,
                points: marker.points,
                center: marker.center,
                radius: marker.radius,
                title: marker.title,
                description: marker.description,
                categories: markerCategories,
                icon: marker.icon,
                color: marker.color,
                createdAt: marker.createdAt,
                updatedAt: marker.updatedAt
            };
        }),
        categories: uniqueCategories,
        categoryVisibility: visibilitySnapshot
    };
    
    // 压缩数据
    const dataStr = JSON.stringify(shareData);
    const encodedData = btoa(encodeURIComponent(dataStr));
    
    // 生成分享链接
    const currentUrl = window.location.href.split('?')[0];
    const shareUrl = `${currentUrl}?share=${encodedData}`;
    
    // 复制到剪贴板
    if (navigator.clipboard) {
        navigator.clipboard.writeText(shareUrl).then(() => {
            showDrawingTip('分享链接已复制到剪贴板！');
            setTimeout(hideDrawingTip, 3000);
        }).catch(() => {
            showShareDialog(shareUrl);
        });
    } else {
        showShareDialog(shareUrl);
    }
}

// 显示分享对话框
function showShareDialog(shareUrl) {
    const dialog = prompt('分享链接（请复制）:', shareUrl);
    if (dialog !== null) {
        showDrawingTip('请手动复制分享链接');
        setTimeout(hideDrawingTip, 2000);
    }
}

// 从URL加载分享的标记
function loadSharedMarkers() {
    const urlParams = new URLSearchParams(window.location.search);
    const shareData = urlParams.get('share');

    if (shareData) {
        try {
            const decodedData = decodeURIComponent(atob(shareData));
            const importData = JSON.parse(decodedData);

            if (importData.markers && Array.isArray(importData.markers)) {
                // 合并分类与可见性
                const importedCategories = Array.isArray(importData.categories) && importData.categories.length > 0
                    ? importData.categories
                    : ['默认'];

                const importedVisibility = (importData.categoryVisibility && typeof importData.categoryVisibility === 'object')
                    ? importData.categoryVisibility
                    : {};

                const mergedCategories = Array.from(new Set([...categories, ...importedCategories]));

                mergedCategories.forEach(category => {
                    if (Object.prototype.hasOwnProperty.call(importedVisibility, category)) {
                        categoryVisibility[category] = importedVisibility[category] !== false;
                    } else if (!Object.prototype.hasOwnProperty.call(categoryVisibility, category)) {
                        categoryVisibility[category] = true;
                    }
                });

                categories = mergedCategories;
                updateCategoryList();
                updateCategorySelect();

                // 替换或追加分享的标记，避免重复
                const sharedIds = new Set(
                    importData.markers
                        .filter(marker => marker && marker.id)
                        .map(marker => marker.id)
                );

                if (sharedIds.size > 0) {
                    markers = markers.filter(marker => {
                        if (sharedIds.has(marker.id)) {
                            if (marker.leafletMarker) {
                                drawingLayer.removeLayer(marker.leafletMarker);
                            }
                            return false;
                        }
                        return true;
                    });
                }

                // 导入标记
                let importCount = 0;
                importData.markers.forEach(markerData => {
                    try {
                        restoreMarker(markerData);
                        importCount++;
                    } catch (error) {
                        console.error('加载分享标记失败:', error);
                    }
                });

                updateMarkersList();
                saveToLocalStorage();

                showDrawingTip(`已加载 ${importCount} 个分享标记`);
                setTimeout(hideDrawingTip, 3000);

                console.log('分享标记加载完成');
            }
        } catch (error) {
            console.error('加载分享数据失败:', error);
            showDrawingTip('分享链接无效或已损坏');
            setTimeout(hideDrawingTip, 3000);
        }
    }
}

// 优化的事件处理器管理
class EventManager {
    constructor() {
        this.listeners = new Map();
        this.throttledEvents = new Map();
        this.debouncedEvents = new Map();
    }
    
    // 添加事件监听器并记录
    addEventListener(element, event, handler, options = {}) {
        const key = `${element.id || element.tagName}-${event}`;
        
        // 如果需要节流
        if (options.throttle) {
            handler = throttle(handler, options.throttle);
        }
        
        // 如果需要防抖
        if (options.debounce) {
            handler = debounce(handler, options.debounce);
        }
        
        element.addEventListener(event, handler, options.passive || false);
        
        // 记录监听器以便后续清理
        if (!this.listeners.has(element)) {
            this.listeners.set(element, []);
        }
        this.listeners.get(element).push({ event, handler });
        
        return handler;
    }
    
    // 移除元素的所有事件监听器
    removeAllListeners(element) {
        const listeners = this.listeners.get(element);
        if (listeners) {
            listeners.forEach(({ event, handler }) => {
                element.removeEventListener(event, handler);
            });
            this.listeners.delete(element);
        }
    }
    
    // 清理所有事件监听器
    cleanup() {
        this.listeners.forEach((listeners, element) => {
            this.removeAllListeners(element);
        });
    }
}

// 全局事件管理器
const eventManager = new EventManager();

// 页面加载完成后初始化
document.addEventListener('DOMContentLoaded', function() {
    console.log('页面开始初始化...');
    
    // 初始化地图
    initMap();
    
    // 初始化分类可见性
    initializeCategoryVisibility();
    
    // 检查服务器连接并加载数据
    checkServerConnection().then(isConnected => {
        if (isConnected) {
            console.log('服务器连接正常，启用服务器同步');
            isServerSyncEnabled = true;
            
            // 优先从服务器加载数据
            loadFromServer().then(success => {
                if (!success) {
                    console.log('服务器无数据，尝试加载本地数据');
                    // 服务器没有数据，尝试加载本地数据
                    loadFromLocalStorage();
                }
                // 加载完成后，尝试加载分享的标记
                loadSharedMarkers();
            }).catch(error => {
                console.error('从服务器加载失败:', error);
                loadFromLocalStorage();
                loadSharedMarkers();
            });
        } else {
            console.log('服务器连接失败，使用本地模式');
            isServerSyncEnabled = false;
            // 加载本地数据
            loadFromLocalStorage();
            // 加载分享的标记
            loadSharedMarkers();
        }
    }).catch(error => {
        console.error('检查服务器连接失败:', error);
        isServerSyncEnabled = false;
        loadFromLocalStorage();
        loadSharedMarkers();
    });
    
    // 使用优化的事件管理器绑定事件
    setupEventListeners();
    
    console.log('页面初始化完成');
});

// 初始化分类可见性
function initializeCategoryVisibility() {
    // 确保默认分类可见
    if (!categoryVisibility.hasOwnProperty('默认')) {
        categoryVisibility['默认'] = true;
    }
}

// 设置事件监听器
function setupEventListeners() {
    const categoryInput = document.getElementById('categoryInput');
    const markerModal = document.getElementById('markerModal');
    
    // 绑定回车键添加分类（防抖处理）
    if (categoryInput) {
        eventManager.addEventListener(categoryInput, 'keypress', function(e) {
            if (e.key === 'Enter') {
                addCategory();
            }
        }, { debounce: 300 });
    }
    
    // 绑定颜色选择器事件（使用事件委托）
    const colorContainer = document.querySelector('.color-selector');
    if (colorContainer) {
        eventManager.addEventListener(colorContainer, 'click', function(e) {
            const colorOption = e.target.closest('.color-option');
            if (colorOption) {
                const color = colorOption.dataset.color;
                setActiveColor(color);
                const markerColorInput = document.getElementById('markerColor');
                if (markerColorInput) {
                    markerColorInput.value = color;
                }
            }
        }, { passive: true });
    }
    
    // 点击模态框外部关闭
    if (markerModal) {
        eventManager.addEventListener(markerModal, 'click', function(e) {
            if (e.target === markerModal) {
                closeModal();
            }
        }, { passive: true });
    }
    
    // 添加新分类按钮事件
    const addNewCategoryBtn = document.getElementById('addNewCategoryBtn');
    const newCategoryInput = document.getElementById('newCategoryInput');
    
    if (addNewCategoryBtn && newCategoryInput) {
        addNewCategoryBtn.addEventListener('click', function() {
            const newCategory = newCategoryInput.value.trim();
            if (newCategory && !categories.includes(newCategory)) {
                categories.push(newCategory);
                updateCategorySelect();
                updateCategoryList();
                
                // 自动选中新添加的分类
                setTimeout(() => {
                    const checkbox = document.getElementById(`cat_${newCategory}`);
                    if (checkbox) {
                        checkbox.checked = true;
                    }
                }, 50);
                
                newCategoryInput.value = '';
                debouncedSave();
            }
        });
        
        // 回车键添加分类
        newCategoryInput.addEventListener('keypress', function(e) {
            if (e.key === 'Enter') {
                addNewCategoryBtn.click();
            }
        });
    }
}

// 设置活动颜色
function setActiveColor(color) {
    document.querySelectorAll('.color-option').forEach(option => {
        option.classList.remove('active');
        if (option.dataset.color === color) {
            option.classList.add('active');
        }
    });
}

// 添加新分类按钮事件监听器
document.addEventListener('DOMContentLoaded', function() {
    const addNewCategoryBtn = document.getElementById('addNewCategoryBtn');
    const newCategoryInput = document.getElementById('newCategoryInput');
    
    if (addNewCategoryBtn && newCategoryInput) {
        // 点击添加按钮
        addNewCategoryBtn.addEventListener('click', function() {
            addNewCategoryFromInput();
        });
        
        // 回车键添加
        newCategoryInput.addEventListener('keypress', function(e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                addNewCategoryFromInput();
            }
        });
        
        // 输入框获得焦点时的样式
        newCategoryInput.addEventListener('focus', function() {
            this.parentElement.style.transform = 'scale(1.02)';
            this.parentElement.style.boxShadow = '0 4px 15px rgba(102, 126, 234, 0.2)';
        });
        
        // 输入框失去焦点时的样式
        newCategoryInput.addEventListener('blur', function() {
            this.parentElement.style.transform = 'scale(1)';
            this.parentElement.style.boxShadow = 'none';
        });
    }
});

function addNewCategoryFromInput() {
    const input = document.getElementById('newCategoryInput');
    if (!input) return;
    
    const categoryName = input.value.trim();
    if (!categoryName) {
        // 添加震动效果提示
        input.style.animation = 'shake 0.5s';
        setTimeout(() => {
            input.style.animation = '';
        }, 500);
        input.focus();
        return;
    }
    
    if (categories.includes(categoryName)) {
        // 显示已存在提示
        showTemporaryMessage('分类已存在！', 'warning');
        input.focus();
        input.select();
        return;
    }
    
    // 添加新分类
    categories.push(categoryName);
    categoryVisibility[categoryName] = true;
    
    // 清空输入框
    input.value = '';
    
    // 更新UI
    updateCategoryList();
    updateCategorySelect();
    
    // 显示成功提示
    showTemporaryMessage(`分类 "${categoryName}" 添加成功！`, 'success');
    
    // 保存数据
    saveToStorage();
    
    console.log('新分类添加成功:', categoryName);
}

// 显示临时消息
function showTemporaryMessage(message, type = 'info') {
    // 创建消息元素
    const messageEl = document.createElement('div');
    messageEl.className = `temp-message temp-message-${type}`;
    messageEl.textContent = message;
    messageEl.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        padding: 12px 20px;
        border-radius: 6px;
        color: white;
        font-weight: 500;
        z-index: 10000;
        transform: translateX(100%);
        transition: transform 0.3s ease;
        box-shadow: 0 4px 12px rgba(0,0,0,0.15);
    `;
    
    // 设置颜色
    const colors = {
        success: '#28a745',
        warning: '#ffc107',
        error: '#dc3545',
        info: '#17a2b8'
    };
    messageEl.style.background = colors[type] || colors.info;
    
    // 添加到页面
    document.body.appendChild(messageEl);
    
    // 显示动画
    setTimeout(() => {
        messageEl.style.transform = 'translateX(0)';
    }, 10);
    
    // 自动隐藏
    setTimeout(() => {
        messageEl.style.transform = 'translateX(100%)';
        setTimeout(() => {
            if (messageEl.parentNode) {
                messageEl.parentNode.removeChild(messageEl);
            }
        }, 300);
    }, 3000);
}

// 日期筛选相关变量
let dateFilter = {
    startDate: null,
    endDate: null,
    isActive: false
};

// 设置日期范围的快捷按钮功能
function setDateRange(range) {
    const today = new Date();
    const startDateInput = document.getElementById('startDate');
    const endDateInput = document.getElementById('endDate');
    
    let startDate, endDate;
    
    switch(range) {
        case 'today':
            startDate = new Date(today);
            endDate = new Date(today);
            break;
        case 'week':
            startDate = new Date(today);
            startDate.setDate(today.getDate() - today.getDay()); // 本周开始（周日）
            endDate = new Date(today);
            endDate.setDate(startDate.getDate() + 6); // 本周结束（周六）
            break;
        case 'month':
            startDate = new Date(today.getFullYear(), today.getMonth(), 1); // 本月第一天
            endDate = new Date(today.getFullYear(), today.getMonth() + 1, 0); // 本月最后一天
            break;
        default:
            return;
    }
    
    // 格式化日期为 YYYY-MM-DD
    const formatDate = (date) => {
        return date.getFullYear() + '-' + 
               String(date.getMonth() + 1).padStart(2, '0') + '-' + 
               String(date.getDate()).padStart(2, '0');
    };
    
    startDateInput.value = formatDate(startDate);
    endDateInput.value = formatDate(endDate);
    
    // 自动应用筛选
    applyDateFilter();
}

// 应用日期筛选
function applyDateFilter() {
    const startDateInput = document.getElementById('startDate');
    const endDateInput = document.getElementById('endDate');
    
    const startDateValue = startDateInput.value;
    const endDateValue = endDateInput.value;
    
    if (!startDateValue && !endDateValue) {
        showTemporaryMessage('请选择开始日期或结束日期', 'warning');
        return;
    }
    
    // 更新筛选状态
    dateFilter.startDate = startDateValue ? new Date(startDateValue) : null;
    dateFilter.endDate = endDateValue ? new Date(endDateValue) : null;
    dateFilter.isActive = true;
    
    // 如果只有结束日期，开始日期设为很早的日期
    if (!dateFilter.startDate && dateFilter.endDate) {
        dateFilter.startDate = new Date('1900-01-01');
    }
    
    // 如果只有开始日期，结束日期设为今天
    if (dateFilter.startDate && !dateFilter.endDate) {
        dateFilter.endDate = new Date();
    }
    
    // 确保结束日期包含整天
    if (dateFilter.endDate) {
        dateFilter.endDate.setHours(23, 59, 59, 999);
    }
    
    // 应用筛选
    updateMarkersVisibility();
    updateMarkersList();
    
    // 显示成功消息
    const startStr = startDateValue || '最早';
    const endStr = endDateValue || '今天';
    showTemporaryMessage(`已筛选 ${startStr} 到 ${endStr} 的标记点`, 'success');
    
    console.log('日期筛选已应用:', dateFilter);
}

// 清除日期筛选
function clearDateFilter() {
    const startDateInput = document.getElementById('startDate');
    const endDateInput = document.getElementById('endDate');
    
    startDateInput.value = '';
    endDateInput.value = '';
    
    dateFilter.startDate = null;
    dateFilter.endDate = null;
    dateFilter.isActive = false;
    
    // 更新显示
    updateMarkersVisibility();
    updateMarkersList();
    
    showTemporaryMessage('日期筛选已清除', 'info');
    
    console.log('日期筛选已清除');
}

// 检查标记是否在日期范围内
function isMarkerInDateRange(marker) {
    if (!dateFilter.isActive) {
        return true; // 如果没有启用日期筛选，显示所有标记
    }
    
    // 获取标记的创建日期
    let markerDate;
    if (marker.createdDate) {
        markerDate = new Date(marker.createdDate);
    } else {
        // 如果没有创建日期，假设是今天创建的
        markerDate = new Date();
    }
    
    // 检查是否在日期范围内
    const isAfterStart = !dateFilter.startDate || markerDate >= dateFilter.startDate;
    const isBeforeEnd = !dateFilter.endDate || markerDate <= dateFilter.endDate;
    
    return isAfterStart && isBeforeEnd;
}

// 主初始化函数（供HTML调用）
function initializeApp() {
    console.log('开始初始化应用...');
    
    // 检查必要的DOM元素是否存在
    if (!document.getElementById('map')) {
        console.error('地图容器未找到');
        if (typeof showError === 'function') {
            showError('地图容器未找到');
        }
        return;
    }
    
    // 检查Leaflet是否已加载
    if (typeof window.L === 'undefined') {
        console.error('Leaflet地图库未加载');
        if (typeof showError === 'function') {
            showError('地图库未加载');
        }
        return;
    }
    
    // 防止重复初始化
    if (map) {
        console.log('应用已经初始化');
        return;
    }
    
    try {
        console.log('初始化地图...');
        // 初始化应用
        initMap();
        
        console.log('初始化分类可见性...');
        // 初始化分类可见性
        initializeCategoryVisibility();
        
        console.log('检查服务器连接...');
        // 检查服务器连接并加载数据
        checkServerConnection().then(isConnected => {
            if (isConnected) {
                console.log('服务器连接正常，启用服务器同步');
                isServerSyncEnabled = true;
                
                // 优先从服务器加载数据
                loadFromServer().then(success => {
                    if (!success) {
                        console.log('服务器无数据，尝试加载本地数据');
                        loadFromLocalStorage();
                    }
                    // 加载完成后，尝试加载分享的标记
                    loadSharedMarkers();
                }).catch(error => {
                    console.error('从服务器加载失败:', error);
                    loadFromLocalStorage();
                    loadSharedMarkers();
                });
            } else {
                console.log('服务器连接失败，使用本地模式');
                isServerSyncEnabled = false;
                loadFromLocalStorage();
                loadSharedMarkers();
            }
        }).catch(error => {
            console.error('检查服务器连接失败:', error);
            isServerSyncEnabled = false;
            loadFromLocalStorage();
            loadSharedMarkers();
        });
        
        console.log('设置事件监听器...');
        // 设置事件监听器
        setupEventListeners();
        
        // 设置页面卸载时的数据同步
        window.addEventListener('beforeunload', function() {
            if (isServerSyncEnabled && navigator.sendBeacon && (markers.length > 0 || categories.length > 1)) {
                const data = {
                    markers: markers,
                    categories: categories,
                    syncTime: new Date().toISOString()
                };
                
                const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
                navigator.sendBeacon(API_BASE_URL, blob);
            }
        });
        
        console.log('应用初始化完成');
        
        // 隐藏加载指示器
        if (typeof hideLoadingIndicator === 'function') {
            setTimeout(hideLoadingIndicator, 500);
        }
        
    } catch (error) {
        console.error('应用初始化失败:', error);
        if (typeof showError === 'function') {
            showError('应用初始化失败: ' + error.message);
        }
    }
}

// 兼容旧版本的自动初始化（如果HTML没有使用新的加载方式）
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function() {
        // 延迟执行，确保HTML中的异步加载器有机会运行
        setTimeout(() => {
            if (typeof window.L !== 'undefined' && !map) {
                initializeApp();
            }
        }, 100);
    });
} else if (typeof window.L !== 'undefined' && !map) {
    initializeApp();
}