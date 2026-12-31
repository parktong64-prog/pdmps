import type { Metadata } from "next";
import { LegalShell, Section } from "../../LegalShell";
import { ZH } from "@/lib/i18n/patient.zh";
import { BUSINESS } from "@/lib/business";

export const metadata: Metadata = {
  title: "隐私政策 | PDM 朴东万整形外科",
  alternates: { canonical: "/zh/privacy" },
};

export default function ZhPrivacyPage() {
  const site = ZH.site;
  const officer = BUSINESS.privacyOfficer;
  return (
    <LegalShell title="隐私政策" lang="zh">
      <Section title="1. 收集的个人信息">
        <p>· 预约时填写的信息：姓名、电子邮箱、电话号码</p>
        <p>
          · 支付信息：银行卡号等支付手段信息由支付服务商（Toss Payments）直接处理，医院不予保存。医院仅记录订单号、金额及批准结果。
        </p>
        <p>· 使用服务过程中自动收集的信息：访问记录、浏览页面、设备及浏览器信息、匿名访客标识符</p>
      </Section>
      <Section title="2. 收集及使用目的">
        <p>· 受理并确认面诊预约，确认面诊费支付</p>
        <p>· 就预约及日程与您联系（通过电子邮件、电话或短信）</p>
        <p>· 分析使用统计并改进服务</p>
      </Section>
      <Section title="3. 保存期限">
        <p>未完成预约的联系信息将在处理完毕后删除，其他预约或面诊仍需使用的信息除外。邮件受理后，付款通知记录仅保留部分隐藏的姓名和电子邮箱，30天后自动删除这两项信息。</p>
        <p>个人信息在收集目的达成后立即销毁。但以下记录依法律规定的期限保存：</p>
        <p>· 合同或撤回订购、付款及提供商品或服务的记录：5年（《电子商务消费者保护法》）</p>
        <p>· 消费者投诉或纠纷处理记录：3年（《电子商务消费者保护法》）</p>
      </Section>
      <Section title="4. 委托处理方及向韩国境外转移">
        <p>为顺利提供服务，医院将以下业务委托给第三方：</p>
        <p>· Toss Payments：处理面诊费支付（海外支付可能经由 PayPal）</p>
        <p>· Supabase、Vercel：数据存储及网站运营（这些服务商可能使用韩国境外的服务器，您的信息可能被转移并保存在境外）</p>
        <p>· Resend 负责发送预约相关邮件，包括付款失败通知。数据可能在韩国境外处理。</p>
        <p>· PostHog：使用统计分析（可能使用韩国境外的服务器）</p>
      </Section>
      <Section title="5. 您的权利">
        <p>
          您可随时通过下方的个人信息保护负责人，请求查阅、更正、删除或停止处理您的个人信息，我们将立即处理。您有权拒绝同意收集和使用个人信息，但若不同意，将无法使用预约服务。
        </p>
      </Section>
      <Section title="6. 安全措施">
        <p>· 最小化访问权限及管理员账号认证</p>
        <p>· 传输数据加密（HTTPS）</p>
      </Section>
      <Section title="7. 个人信息保护负责人">
        <p>
          姓名：{site.officerName} · 电子邮箱：{officer.email}
        </p>
        <p>
          {site.name} · {site.address} · {site.telLabel} {site.phone}
        </p>
      </Section>
      <Section title="8. 政策变更">
        <p>本政策自 {site.policyDate} 起施行。如内容有变更，我们将在本页面公告。</p>
      </Section>
    </LegalShell>
  );
}
