# FARAWAY: Ağ İşıq

Üç ölçülü, bulud dənizi üzərində yerləşən sakit kəşfiyyat oyunu.

## Yerli işə salmaq

Tələb olunanlar: Node.js 22+ və pnpm 10.

```sh
cd faraway-pages
pnpm install
pnpm dev
pnpm build
pnpm test
pnpm smoke
```

## GitHub Pages

Hesabatın kökündəki `.github/workflows/pages.yml` işi `faraway-pages` qovluğu üzərində build edir
və hazır oyunu GitHub Pages-ə yükləyir. GitHub-da **Settings → Pages → Source** bölməsində
**GitHub Actions** seçimini aktiv saxlayın.
