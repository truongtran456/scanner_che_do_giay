'use strict';

const RCVConfig = {
    APP_NAME: 'Rung Chuông Vàng',
    APP_TAGLINE: 'Rung chuông · Trả lời · Giành chiến thắng!',
    APP_VERSION: '3.0',

    // URL của scanner app (chế độ quét thẻ giấy - Vercel)
    SCANNER_APP_URL: 'https://scanner-kappa-one.vercel.app',
    STORAGE_KEY: 'rcvScannerUrl',
    OLD_URLS: [
        'https://che-do-giay-scanner.vercel.app',
        'https://scanner-che-do-giay.vercel.app',
        'https://scanner-kappa-one.vercel.app'
    ],

    // Chế độ chơi
    GAME_MODES: {
        PAPER: 'paper',        // Quét thẻ giấy (Plickers)
        ONLINE: 'online',      // Phòng máy - học sinh dùng điện thoại
        TOUCH: 'touch'         // Màn hình tương tác - chạm A/B/C/D trên màn chiếu
    },

    // Cấu hình mặc định trò chơi
    DEFAULTS: {
        timePerQuestion: 15,       // giây / câu
        scoringMode: 'per_question', // 'per_question' | 'by_time'
        shuffleQuestions: false,
        shuffleAnswers: false,
        maxPoints: 1000,           // điểm tối đa / câu khi tính theo thời gian
        basePoints: 500            // điểm cơ bản khi tính theo câu
    },

    getScannerBaseUrl() {
        const custom = (localStorage.getItem(this.STORAGE_KEY) || '').trim().replace(/\/$/, '');
        if (this.OLD_URLS.includes(custom)) {
            localStorage.removeItem(this.STORAGE_KEY);
            return this.SCANNER_APP_URL;
        }
        return custom || this.SCANNER_APP_URL;
    },

    saveScannerBaseUrl(url) {
        const u = (url || '').trim().replace(/\/$/, '');
        if (u) localStorage.setItem(this.STORAGE_KEY, u);
        else localStorage.removeItem(this.STORAGE_KEY);
    },

    // URL cho scanner quét thẻ giấy (chế độ paper)
    getScannerJoinUrl(sessionId) {
        if (!sessionId) return '';
        const base = this.getScannerBaseUrl().replace(/\/$/, '');
        return `${base}/?session=${encodeURIComponent(sessionId)}`;
    },

    // URL cho học sinh tham gia phòng máy (chế độ online)
    // Trỏ tới student-app deploy trên Vercel (đặt URL sau khi deploy)
    STUDENT_APP_URL: 'https://rung-chuong.vercel.app',

    getOnlineJoinUrl(roomCode) {
        if (!roomCode) return '';
        // Nếu đã cấu hình URL student-app Vercel thì dùng
        const studentUrl = (this.STUDENT_APP_URL || '').trim().replace(/\/$/, '');
        if (studentUrl) {
            return `${studentUrl}/?room=${encodeURIComponent(roomCode)}`;
        }
        // Fallback: dùng student-app local khi chạy từ máy
        const base = window.location.href.replace(/[^/]*$/, '').replace(/\/$/, '');
        return `${base}/student-app/index.html?room=${encodeURIComponent(roomCode)}`;
    },

    // Lưu / đọc cấu hình game
    getGameSettings() {
        try {
            const raw = localStorage.getItem('rcvGameSettings');
            if (raw) return { ...this.DEFAULTS, ...JSON.parse(raw) };
        } catch (_) {}
        return { ...this.DEFAULTS };
    },

    saveGameSettings(settings) {
        localStorage.setItem('rcvGameSettings', JSON.stringify({ ...this.getGameSettings(), ...settings }));
    }
};

// Alias để không phải đổi các chỗ dùng PaperModeConfig cũ
const PaperModeConfig = RCVConfig;

if (typeof module !== 'undefined') module.exports = RCVConfig;
