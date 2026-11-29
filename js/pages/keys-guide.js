import { el } from '../dom.js';

function link(title, href) {
  return el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, title);
}

export function keysGuide(open) {
  return el('details', { className: 'card', open },
    el('summary', {}, '내 API 키 발급 및 제한 방법'),
    el('ol', {},
      el('li', {}, link('Google Cloud 콘솔', 'https://console.cloud.google.com/'), '에서 프로젝트를 만드세요.'),
      el('li', {}, 'API 및 서비스의 라이브러리에서 YouTube Data API v3를 사용 설정하세요.'),
      el('li', {}, '사용자 인증 정보에서 API 키를 만든 뒤 API 제한을 YouTube Data API v3로 설정하세요.'),
      el('li', {}, '애플리케이션 제한을 웹사이트로 선택하고 현재 앱 주소 ', el('code', {}, location.origin),
        '를 허용 목록에 추가하세요. 사이트 전역 허용이 필요하면 주소 뒤에 ', el('code', {}, '/*'), '를 붙이세요.'),
      el('li', {}, '키를 아래에 붙여 넣고 키 확인을 누르세요. 확인은 YouTube 1단위를 사용합니다.')),
    el('p', {}, 'AI 제목 제안은 선택 기능입니다. 사용하려면 ', link('Google AI Studio', 'https://aistudio.google.com/apikey'),
      '에서 Gemini API 키를 발급하세요.'),
    el('p', {}, '키는 이 브라우저에만 저장되며 Google로만 전송됩니다. 자동완성은 Google의 JSONP 스크립트를 이 페이지에서 실행합니다. ',
      '이 스크립트는 이론상 같은 페이지의 localStorage에 접근할 수 있습니다. YouTube 키를 해당 API와 이 앱 주소로 제한하세요.'));
}
