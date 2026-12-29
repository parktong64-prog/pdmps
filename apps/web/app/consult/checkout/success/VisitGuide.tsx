import { BUSINESS } from "@/lib/business";
import { foreignText, type Lang } from "@/lib/i18n/patient";

const guides = {
  ko: {
    title: "상담 준비사항",
    items: [
      ["질문과 요청사항", "궁금한 점과 원하시는 내용을 빠짐없이 자세히 메모해 오세요."],
      ["참고 사진", "수술에 참고할 연예인 사진이나 본인의 10년 전 사진을 준비해 주세요."],
      ["시술·수술 이력", "지금까지 받으신 모든 시술과 수술 내용을 빠짐없이 자세히 적어 오세요."],
    ],
    ahead: "위 세 가지를 병원 카카오톡(pspdm)이나 문자로 미리 보내주시면 상담을 더 빠르고 원활하게 진행할 수 있습니다.",
    parking: "주차 안내",
    parkingNotes: [
      "건물 내 주차는 무료입니다.",
      "기계식 주차장에 직접 주차하셔야 하며, 발렛 서비스는 제공되지 않습니다.",
      "만차이거나 대형 차량인 경우 주차타워에 진입할 수 없으니 인근 유료 주차장을 이용해 주세요.",
    ],
    contact: "예약 변경 및 기타 문의",
  },
  en: {
    title: "Preparing for your consultation",
    items: [
      ["Questions and requests", "Write down all your questions and what you would like to achieve in detail."],
      ["Reference photos", "Bring a photo of a celebrity for reference or a photo of yourself from 10 years ago."],
      ["Previous procedures and surgeries", "Bring detailed notes on all the procedures and surgeries you have had."],
    ],
    ahead: "For a smoother, quicker consultation, you can send all three items to the clinic in advance via KakaoTalk (pspdm) or text message.",
    parking: "Parking",
    parkingNotes: [
      "Parking in the building is free.",
      "Please park your own car in the mechanical parking system. Valet parking is not available.",
      "If the parking tower is full or you have a large vehicle, you cannot enter the tower. Please use a nearby paid parking lot.",
    ],
    contact: "Booking changes and questions",
  },
  zh: {
    title: "面诊前的准备",
    items: [
      ["问题和需求", "请提前详细记录所有想咨询的问题和您的具体需求。"],
      ["参考照片", "请带上可供手术参考的明星照片或您本人10年前的照片。"],
      ["治疗和手术史", "请事先详细记录您以往接受过的所有治疗和手术，避免遗漏。"],
    ],
    ahead: "您可以提前通过医院的 KakaoTalk（pspdm）或短信发送以上三项资料，以便面诊更快捷、顺利。",
    parking: "停车指南",
    parkingNotes: [
      "楼内停车免费。",
      "本楼使用机械式停车设备，需自行停车，不提供代客泊车服务。",
      "车位已满时无法进入停车塔，大型车辆也无法进入。请使用附近的收费停车场。",
    ],
    contact: "预约变更及其他咨询",
  },
  ru: {
    title: "Подготовка к консультации",
    items: [
      ["Вопросы и пожелания", "Заранее подробно запишите все ваши вопросы и пожелания."],
      ["Фотографии", "Принесите фото знаменитости в качестве ориентира для операции или свою фотографию десятилетней давности."],
      ["Процедуры и операции", "Подробно запишите все процедуры и операции, которые вы проходили ранее."],
    ],
    ahead: "Чтобы консультация прошла быстрее и удобнее, вы можете заранее отправить все три пункта в клинику через KakaoTalk (pspdm) или по СМС.",
    parking: "Парковка",
    parkingNotes: [
      "Парковка в здании бесплатная.",
      "На механизированной парковке нужно парковаться самостоятельно. Услуги парковщика не предоставляются.",
      "Если мест нет или у вас крупногабаритный автомобиль, въезд на парковку невозможен. Воспользуйтесь ближайшей платной стоянкой.",
    ],
    contact: "Перенос записи и другие вопросы",
  },
} as const;

export default function VisitGuide({ lang }: { lang: Lang }) {
  const guide = guides[lang];
  const phone = lang === "ko" ? BUSINESS.phone : foreignText(lang).site.phone;
  return (
    <div className="my-5 space-y-5 border-y border-[var(--line)] py-5 text-left text-[0.88rem] leading-relaxed text-[var(--ink-soft)]">
      <section>
        <h2 className="mb-3 text-[1.12rem] font-bold text-[var(--ink)]">{guide.title}</h2>
        <ol className="space-y-3" role="list">
          {guide.items.map(([title, description], index) => (
            <li key={title} className="flex gap-2.5">
              <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] font-bold text-[var(--accent-ink)]">
                {index + 1}
              </span>
              <div>
                <h3 className="font-bold text-[var(--ink)]">{title}</h3>
                <p>{description}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-4 rounded-[10px] bg-[var(--accent-soft)] p-3 text-[var(--accent-ink)]">{guide.ahead}</p>
      </section>
      <section>
        <h2 className="mb-2 text-[1.12rem] font-bold text-[var(--ink)]">{guide.parking}</h2>
        <ul className="list-disc space-y-1.5 pl-5 marker:text-[var(--accent)]">
          {guide.parkingNotes.map((note) => <li key={note}>{note}</li>)}
        </ul>
      </section>
      <p className="flex flex-wrap items-center justify-between gap-x-3">
        {guide.contact}
        <a href={`tel:${phone}`} className="font-bold whitespace-nowrap text-[var(--accent-ink)] underline underline-offset-4">{phone}</a>
      </p>
    </div>
  );
}
