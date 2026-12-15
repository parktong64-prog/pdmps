import type { Metadata } from "next";
import { LegalShell, Section } from "../../LegalShell";
import { RU } from "@/lib/i18n/patient.ru";
import { foreignDepositLabel } from "@/lib/i18n/patient";
import { BUSINESS } from "@/lib/business";

export const metadata: Metadata = {
  title: "Правила возврата | Клиника PDM",
  alternates: { canonical: "/ru/refund" },
};

export default function RuRefundPage() {
  const site = RU.site;
  return (
    <LegalShell title="Правила возврата" lang="ru">
      <Section title="1. Оплата консультации">
        <p>
          При записи на консультацию по Face Lift вносится оплата за очную консультацию в размере {foreignDepositLabel("ru", { usdSuffix: true })}. В стоимость входит одна очная консультация; операция не включена. Запись
          подтверждается после одобрения платежа.
        </p>
      </Section>
      <Section title="2. Не подлежит возврату">
        <p>
          Оплата консультации не возвращается по любым причинам на стороне клиента, включая отмену, перенос времени или неявку
          (no-show). Это указано на экране перед оплатой, и, продолжая оплату, вы с этим соглашаетесь.
        </p>
      </Section>
      <Section title="3. Когда выполняется возврат">
        <p>Оплата консультации возвращается полностью в следующих случаях:</p>
        <p>
          · Консультация не смогла состояться в назначенные дату и время по причинам на стороне Клиники (например, врач
          недоступен или изменилось расписание клиники)
        </p>
        <p>
          · С вас списали средства несколько раз за одну запись из-за системной ошибки, либо платёж прошёл, но запись не
          была подтверждена
        </p>
      </Section>
      <Section title="4. Как и когда выполняется возврат">
        <p>
          Возврат осуществляется отменой платежа тем способом, которым вы платили. В зависимости от банка-эмитента или
          платёжного сервиса отмена может отобразиться через несколько рабочих дней (обычно от 3 до 7).
        </p>
      </Section>
      <Section title="5. Контакты">
        <p>
          {site.name} · {site.telLabel} {site.phone} · Эл. почта {BUSINESS.privacyOfficer.email}
        </p>
      </Section>
    </LegalShell>
  );
}
