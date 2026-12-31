/**
 * cardart.ts - 카드 그림. 고른 카드 시트에서 지금 크기에 맞춘 카드를 한 번만 만들어 간직한다.
 *
 * 매 프레임 큰 시트를 줄여 그리면 느리고 흐리다. 카드마다 둥근 모서리, 가는 테두리, 그림자까지 넣은
 * 작은 캔버스를 만들어 두면 그릴 때는 1:1 로 찍기만 한다. (한 장 O(픽셀), 그 뒤로는 찍기 한 번)
 */
import { loadImage } from './assets.js';
import { frontCell, frontOf } from './theme.js';
/** 그림자가 카드 밖으로 나가는 폭 ÷ 카드의 폭 */
const MARGIN = 0.08;
export class CardArt {
    constructor() {
        this.cache = new Map();
        this.frontSheet = null;
        this.front = frontOf('big');
        this.w = 0;
        this.h = 0;
        this.dpr = 1;
        this.turn = 0;
    }
    /** 카드 모양을 바꾼다. 그림을 다 읽은 뒤에 한꺼번에 바뀌므로 도중에 빈 카드가 보이지 않는다. */
    async use(frontId) {
        const mine = ++this.turn, front = frontOf(frontId);
        const sheet = await loadImage(front.sheet);
        if (mine !== this.turn)
            return; // 그 사이에 또 바꿨다
        this.front = front;
        this.frontSheet = sheet;
        this.cache.clear();
    }
    resize(w, h, dpr) {
        if (w === this.w && h === this.h && dpr === this.dpr)
            return;
        this.w = w;
        this.h = h;
        this.dpr = dpr;
        this.cache.clear();
    }
    /** 카드를 (x, y) 에 찍는다. */
    draw(ctx, name, x, y) {
        let img = this.cache.get(name);
        if (!img) {
            img = this.make(name);
            this.cache.set(name, img);
        }
        const m = this.w * MARGIN;
        ctx.drawImage(img, x - m, y - m, this.w + m * 2, this.h + m * 2);
    }
    make(name) {
        const { w, h, dpr } = this, m = w * MARGIN, r = w * 0.075;
        const c = document.createElement('canvas');
        c.width = Math.ceil((w + m * 2) * dpr);
        c.height = Math.ceil((h + m * 2) * dpr);
        const g = c.getContext('2d');
        g.scale(c.width / (w + m * 2), c.height / (h + m * 2));
        g.translate(m, m);
        const path = () => { g.beginPath(); g.roundRect(0, 0, w, h, r); };
        g.save();
        g.shadowColor = 'rgba(0,0,0,0.42)';
        g.shadowBlur = m * 0.8 * dpr;
        g.shadowOffsetY = m * 0.25 * dpr;
        path();
        g.fillStyle = '#fff';
        g.fill();
        g.restore();
        g.save();
        path();
        g.clip();
        g.imageSmoothingQuality = 'high';
        const sheet = this.frontSheet, cell = frontCell(this.front, name);
        if (sheet) {
            const cw = sheet.naturalWidth / cell.cols, ch = sheet.naturalHeight / cell.rows;
            g.drawImage(sheet, cell.col * cw, cell.row * ch, cw, ch, 0, 0, w, h);
        }
        else { // 그림이 없어도 놀 수 있게 글자로
            g.fillStyle = 'hd'.includes(name[0]) ? '#c62828' : '#1a1a22';
            g.font = `bold ${h * 0.24}px serif`;
            g.textAlign = 'center';
            g.textBaseline = 'middle';
            g.fillText({ s: '♠', h: '♥', d: '♦', c: '♣' }[name[0]] + name.slice(1).toUpperCase(), w / 2, h * 0.16);
        }
        g.restore();
        path();
        g.strokeStyle = 'rgba(0,0,0,0.35)';
        g.lineWidth = Math.max(0.75, w * 0.008);
        g.stroke();
        return c;
    }
}
//# sourceMappingURL=cardart.js.map