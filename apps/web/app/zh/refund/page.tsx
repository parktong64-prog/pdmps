import type { Metadata } from "next";
import { LegalShell, Section } from "../../LegalShell";
import { ZH } from "@/lib/i18n/patient.zh";
import { foreignDepositUsd } from "@/lib/i18n/patient";
import { BUSINESS } from "@/lib/business";

export const metadata: Metadata = {
  title: "退款政策 | PDM 朴东万整形外科",
  alternates: { canonical: "/zh/refund" },
};

export default function ZhRefundPage() {
  const site = ZH.site;
  return (
    <LegalShell title="退款政策" lang="zh">
      <Section title="1. 面诊费">
        <p>预约 Face Lift 面诊时，需支付 USD {foreignDepositUsd("zh")} 的面诊费。此费用仅包含一次到院面诊，不包含手术费用。付款及预约确认成功后，预约即告确定。</p>
      </Section>
      <Section title="2. 不予退还">
        <p>
          因客户自身原因，包括取消、变更日程或未到诊（no-show），面诊费均不予退还。付款前屏幕上会显示该内容，继续付款即视为您同意此条款。
        </p>
      </Section>
      <Section title="3. 退款情形">
        <p>出现以下情况时，面诊费将全额退还：</p>
        <p>· 因医院方面的原因（例如医生无法接诊或医院日程变更），无法在预约的日期和时间进行面诊</p>
        <p>· 因系统错误，同一预约被重复扣款，或已付款但预约未能确定</p>
      </Section>
      <Section title="4. 退款方式及时间">
        <p>
          退款通过您所使用的支付方式取消付款来办理。视发卡行或支付服务不同，取消结果显示可能需要数个工作日（通常为3至7天）。
        </p>
      </Section>
      <Section title="5. 联系方式">
        <p>
          {site.name} · {site.telLabel} {site.phone} · 电子邮箱 {BUSINESS.privacyOfficer.email}
        </p>
      </Section>
    </LegalShell>
  );
}
