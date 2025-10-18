// 懒加载模块
class LazyLoader {
    constructor() {
        this.loadedModules = new Set();
        this.loadingPromises = new Map();
    }

    // 懒加载CSS
    loadCSS(href, id = null) {
        return new Promise((resolve, reject) => {
            if (id && this.loadedModules.has(id)) {
                resolve();
                return;
            }

            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = href;
            if (id) link.id = id;

            link.onload = () => {
                if (id) this.loadedModules.add(id);
                resolve();
            };
            link.onerror = reject;

            document.head.appendChild(link);
        });
    }

    // 懒加载JavaScript
    loadJS(src, id = null) {
        if (id && this.loadingPromises.has(id)) {
            return this.loadingPromises.get(id);
        }

        const promise = new Promise((resolve, reject) => {
            if (id && this.loadedModules.has(id)) {
                resolve();
                return;
            }

            const script = document.createElement('script');
            script.src = src;
            script.async = true;
            if (id) script.id = id;

            script.onload = () => {
                if (id) this.loadedModules.add(id);
                resolve();
            };
            script.onerror = reject;

            document.head.appendChild(script);
        });

        if (id) {
            this.loadingPromises.set(id, promise);
        }

        return promise;
    }

    // 预加载资源
    preload(href, as = 'script') {
        const link = document.createElement('link');
        link.rel = 'preload';
        link.href = href;
        link.as = as;
        document.head.appendChild(link);
    }

    // 图片懒加载
    lazyLoadImages() {
        const images = document.querySelectorAll('img[data-src]');
        const imageObserver = new IntersectionObserver((entries, observer) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    const img = entry.target;
                    img.src = img.dataset.src;
                    img.removeAttribute('data-src');
                    observer.unobserve(img);
                }
            });
        });

        images.forEach(img => imageObserver.observe(img));
    }

    // 模块懒加载
    async loadModule(moduleName) {
        switch (moduleName) {
            case 'fontawesome':
                return this.loadCSS('https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.0.0/css/all.min.css', 'fontawesome');
            
            case 'leaflet':
                await this.loadCSS('./leaflet.css', 'leaflet-css');
                return this.loadJS('./leaflet.js', 'leaflet-js');
            
            default:
                throw new Error(`Unknown module: ${moduleName}`);
        }
    }
}

// 全局实例
window.lazyLoader = new LazyLoader();