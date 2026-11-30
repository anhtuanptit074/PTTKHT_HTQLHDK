import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { entryPage, PublicSite } from './PublicSite';

describe('Public service entry', () => {
  it('keeps registration, shared login and workspace on separate URLs', () => {
    expect(entryPage('/')).toBe('landing');
    expect(entryPage('/dang-ky')).toBe('register');
    expect(entryPage('/dang-nhap')).toBe('login');
    expect(entryPage('/app')).toBe('workspace');
  });
  it('explains the service without presenting illustrated results as real scans', () => {
    const html = renderToStaticMarkup(createElement(PublicSite, { page: 'landing' }));
    expect(html).toContain('QUÉT VÀ KIỂM TRA WEBSITE ĐỊNH KỲ');
    expect(html).toContain('HƯỚNG DẪN SỬ DỤNG');
    expect(html).toContain('Không phải kết quả quét thực tế');
    expect(html).toContain('href="/dang-ky"');
    expect(html).toContain('href="/dang-nhap"');
  });
  it('offers only owner registration with confirmation and no role selector', () => {
    const html = renderToStaticMarkup(createElement(PublicSite, { page: 'register' }));
    expect(html).toContain('name="confirmPassword"');
    expect(html).toContain('minLength="12"');
    expect(html).not.toContain('<select');
    expect(html).not.toContain('name="role');
    expect(html).toContain('Các quyền này do quản trị viên cấp');
  });
  it('uses one login form for every role', () => {
    const html = renderToStaticMarkup(createElement(PublicSite, { page: 'login' }));
    expect(html).toContain('name="username"');
    expect(html.toLowerCase()).toContain('autocomplete="current-password"');
    expect(html).not.toContain('<select');
  });
});
