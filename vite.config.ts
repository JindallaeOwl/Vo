import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
// 결과물은 HTML 파일 하나. 서버 없이도 열린다.
export default defineConfig({ base: './', plugins: [viteSingleFile()], build: { minify: false, target: 'es2022' } });
