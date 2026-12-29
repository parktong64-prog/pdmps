# 결제 승인·자동 해제 수정 배포 기록 (2026-12-28 KST)

## 확인된 운영 상태

- Vercel Production `TOSS_SECRET_KEY`, `NEXT_PUBLIC_TOSS_CLIENT_KEY`: 화면에 12월 23일 갱신 표시. 값은 열람하거나 복사하지 않았다.
- 12월 23일 13:35 및 13:59 재배포 Ready, 14:29 배포 `f00b8b7`가 booking.parkdongman.com의 Current Production으로 확인됐다.
- 이 메타데이터는 실제 인증 성공이나 국내/해외 승인 성공을 증명하지 않는다. 현재 키의 PG 인증 결과는 미확인.
- 연결된 Supabase `gyymnrfsqcqnnsqqlrmy`에는 회계용 clinic_* 테이블만 존재한다. 예약 DB가 아니므로 변경하지 않았다. 예약 DB 브라우저 로그인은 완료되지 않았다.

## 수정 범위

1. 실패 페이지는 표시만 한다. URL의 orderId/code를 취소 증거로 사용하지 않는다. 네 언어의 시간 해제 단정도 제거한다.
2. 클라이언트 키 확인과 SDK 로드를 예약 생성보다 먼저 수행한다. 서버 키 미설정 시 새 홀드를 만들지 않는다.
3. DB 마이그레이션과 짝을 이루는 앱 수정: PG 승인 요청 전에 durable claim을 커밋한다. 만료·관리자 취소·슬롯 해제·과거 앱의 삭제 경로로부터 승인 중 주문을 보호한다.
4. 동일 키의 재요청은 PG 조회만 한다. 승인 응답 유실, 타임아웃, 인증 오류, DB 저장 실패는 결과 확인 전까지 홀드를 보존한다. 중복 PG POST를 보내지 않는다.
5. 금액·통화·주문·결제키·DONE 검증 후 paid/confirmed/booked를 한 트랜잭션으로 기록한다. 확정 갱신 0건을 무조건 성공으로 반환하던 경로를 없앤다.
6. 앱 만료 정리와 DB 크론은 같은 5분 여유 규칙 및 잠금을 사용한다. 예약 생성 시 기록된 금액이 없는 과거 주문은 추정 승인하지 않는다.

## 검증

- `node tests/consultation-fee-mock.mjs`: 208개 assertion 통과. 실제 앱 소스와 새 SQL을 로컬 PGlite(PostgreSQL WASM)에서 실행. PG·알림은 모의 처리. 마이그레이션 미적용 시 신규 환자·홀드 생성 차단 포함.
- `node tests/checkout-failure-render.mjs`: 실패 Server Component 4개 언어 × 4개 오류 코드, 16개 읽기 전용 렌더링 통과.
- `next typegen`, TypeScript 검사, 변경 TS/TSX ESLint, `next build` 통과.
- 실제 Supabase 스키마, pg_cron 실행, 다중 연결 경쟁, PG 인증/실결제, 운영 배포 검증은 별도이며 위 테스트로 대체하지 않는다.

## DB 포함 변경의 운영 적용 선행 조건

이 마이그레이션과 RPC 앱 코드는 함께 적용해야 한다. DB 함수가 없으면 승인 요청을 하지 않고 오류를 반환하므로 앱만 먼저 배포하지 않는다.

1. 예약 사이트의 Supabase 프로젝트를 URL/테이블/배포 환경으로 교차 확인한다. 읽기 전용으로 실제 reservations/payments/reservation_slots의 컬럼·제약·트리거, 적용 마이그레이션, 기존 cron 정의를 확인한다. 회계 프로젝트에 적용하지 않는다.
2. staging의 실제 PostgreSQL 다중 연결에서 승인 선점 대 만료, 중복 콜백, 오래된 삭제 worker, 관리자 취소/차단 경쟁을 검증한다. schema fixture는 운영 스키마가 아니다.
3. 신규 체크아웃을 잠시 멈추고 기존 승인 요청이 종료될 때까지 기다리는 배포 절차를 확보한다. 기존 cron을 통제한 상태에서 마이그레이션을 적용한 뒤 앱을 배포하고 cron 정의·권한을 재검증한다. 승인 중인 기존 요청이 있는 상태에서 무계획하게 마이그레이션을 실행하지 않는다.
4. 서비스 권한에서 새 RPC가 존재하는지 읽기로 확인하고, Production 배포와 연결 도메인을 확인한다. 테스트 주문은 별도의 허가된 테스트 환경에서 수행한다.
5. 보호된 pending 주문은 자동 삭제하지 않는다. Toss 조회의 주문·금액·통화·키·DONE을 검증하여 동일 finish RPC로 복구한다. 결과가 미확인이거나 확정된 거절인 경우도 이번 패치에서 자동으로 삭제하지 않으며, 승인/정산 대조 후 별도 복구 절차가 필요하다.

## 제한과 복구

- 미확인·실패 승인 요청은 보호된 홀드로 남을 수 있다. 무조건 해제하는 것보다 이중 예약·결제 누락 방지가 우선이며 운영 대사 대상이다.
- 새 컬럼을 지우거나 보호 트리거를 제거해 승인 중 주문을 강제 해제하지 않는다. 앱 롤백 시에도 보호 기능은 유지한다. 이전 앱은 새 보호 규칙과 RPC를 모르므로 롤백 전 신규 결제를 중단하고 대사한다.
- DB 적용 전에는 실패 화면 제거 등 독립 hotfix만 배포 가능하다. 해당 hotfix만으로 cron/승인 경쟁 전체가 해결된 것은 아니다.
- 키 재발급 값·실제 paymentKey·환자 정보를 이 문서나 테스트에 기록하지 않는다. 키 확인은 운영 런타임에서 읽기 전용 PG 조회로 하고, 인증/키 내용은 로그로 남기지 않는다.

근거: [Vercel 환경변수](https://vercel.com/parktong64-5754/pdmps/settings/environment-variables), [확인 당시 운영 배포](https://vercel.com/parktong64-5754/pdmps/7R1mvQmfp3VTtFDAmKwPHet8hWv1), [Supabase 함수](https://supabase.com/docs/guides/database/functions), [Toss 응답 유실 처리](https://docs.tosspayments.com/resources/faq).
