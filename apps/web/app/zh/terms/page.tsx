import type { Metadata } from "next";
import Link from "next/link";
import { LegalShell, Section } from "../../LegalShell";
import { ZH } from "@/lib/i18n/patient.zh";
import { foreignDepositUsd } from "@/lib/i18n/patient";
import { BUSINESS } from "@/lib/business";

export const metadata: Metadata = {
  title: "使用条款 | PDM 朴东万整形外科",
  alternates: { canonical: "/zh/terms" },
};

export default function ZhTermsPage() {
  const site = ZH.site;
  return (
    <LegalShell title="使用条款" lang="zh">
      <Section title="第1条（目的）">
        <p>
          本条款规定 {site.name}（以下简称“医院”）提供的 Face Lift 面诊预约服务（以下简称“服务”）在使用过程中，医院与用户之间的权利、义务及责任事项。
        </p>
      </Section>
      <Section title="第2条（服务内容）">
        <p>医院提供以下服务：</p>
        <p>· 手术相关信息及面诊申请</p>
        <p>· 预约到院面诊并支付预约金</p>
      </Section>
      <Section title="第3条（信息不构成诊断）">
        <p>
          本网站上的视频等信息，是为帮助您了解手术而提供的一般性参考资料，不保证任何效果，也不能替代医学诊断。您的实际状况及适合的方法，将由医生在面诊时当面说明。
        </p>
      </Section>
      <Section title="第4条（预约与预约金）">
        <p>
          在服务中选择可预约的日期和时间并支付预约金（USD {foreignDepositUsd("zh")}）后，预约即告确定。预约金通过支付服务商（Toss Payments）支付，付款获批后，屏幕上将显示确认信息。
        </p>
      </Section>
      <Section title="第5条（取消与退款）">
        <p>
          预约金的取消和退款依据
          <Link href="/zh/refund" className="underline underline-offset-2">
            《退款政策》
          </Link>
          办理。
        </p>
      </Section>
      <Section title="第6条（用户义务）">
        <p>用户须填写真实准确的姓名、电子邮箱和电话号码，不得盗用他人信息，也不得妨碍服务的正常运营。</p>
      </Section>
      <Section title="第7条（个人信息）">
        <p>
          医院依据
          <Link href="/zh/privacy" className="underline underline-offset-2">
            《隐私政策》
          </Link>
          保护用户的个人信息。
        </p>
      </Section>
      <Section title="第8条（责任限制）">
        <p>
          因自然灾害、通信故障等不可抗力而无法提供服务时，医院不承担责任。但因医院原因导致面诊无法进行时，将依据退款政策退还预约金。
        </p>
      </Section>
      <Section title="第9条（争议）">
        <p>与服务使用有关的争议适用大韩民国法律，管辖法院依据大韩民国《民事诉讼法》确定。</p>
      </Section>
      <Section title="医院信息">
        <p>
          {site.name} · {site.ceoLabel} {site.ceo} · {site.bizNoLabel} {BUSINESS.bizNo}
        </p>
        <p>
          {site.address} · {site.telLabel} {site.phone}
        </p>
      </Section>
    </LegalShell>
  );
}
