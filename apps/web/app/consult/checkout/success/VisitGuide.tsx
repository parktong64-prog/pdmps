import { BUSINESS } from "@/lib/business";
import { foreignText, type Lang } from "@/lib/i18n/patient";
import SaveGuideImage from "./SaveGuideImage";

const guides = {
  ko: {
    save: "상담·주차 안내 이미지 저장",
    saveHint: "공유 메뉴가 열리면 ‘이미지 저장’을 선택해 주세요.",
    preview: "안내 이미지 보기",
    hint: "아래 이미지를 길게 눌러 저장할 수도 있습니다.",
    error: "이미지를 만들지 못했습니다. 화면을 캡처해 주세요.",
    title: "상담 준비사항",
    items: [
      ["질문과 요청사항", "궁금한 점과 원하시는 내용을 빠짐없이 자세히 메모해 오세요."],
      ["참고 사진", "수술에 참고할 연예인 사진이나 본인의 10년 전 사진을 준비해 주세요."],
      ["시술·수술 이력", "지금까지 받으신 모든 시술과 수술 내용을 빠짐없이 자세히 적어 오세요."],
    ],
    ahead: "개인정보 보호를 위해 위 자료는 카카오톡이나 문자로 미리 보내지 마시고 내원 시 지참해 주세요. 예약 문의는 아래 전화번호로 연락해 주세요.",
    parking: "주차 안내",
    parkingNotes: [
      "건물 내 주차는 무료입니다.",
      "기계식 주차장에 직접 주차하셔야 하며, 발렛 서비스는 제공되지 않습니다.",
      "만차이거나 대형 차량인 경우 주차타워에 진입할 수 없으니 인근 유료 주차장을 이용해 주세요.",
    ],
    contact: "예약 변경 및 기타 문의",
  },
  en: {
    save: "Save visit and parking guide as an image",
    saveHint: "If the share menu opens, choose Save Image.",
    preview: "View guide image",
    hint: "You can also press and hold the image below to save it.",
    error: "Could not create the image. Please take a screenshot.",
    title: "Preparing for your consultation",
    items: [
      ["Questions and requests", "Write down all your questions and what you would like to achieve in detail."],
      ["Reference photos", "Bring a photo of a celebrity for reference or a photo of yourself from 10 years ago."],
      ["Previous procedures and surgeries", "Bring detailed notes on all the procedures and surgeries you have had."],
    ],
    ahead: "To protect your privacy, please bring these materials to your consultation instead of sending them by KakaoTalk or text message. For booking questions, call the number below.",
    parking: "Parking",
    parkingNotes: [
      "Parking in the building is free.",
      "Please park your own car in the mechanical parking system. Valet parking is not available.",
      "If the parking tower is full or you have a large vehicle, you cannot enter the tower. Please use a nearby paid parking lot.",
    ],
    contact: "Booking changes and questions",
  },
  zh: {
    save: "保存面诊及停车指南图片",
    saveHint: "如弹出分享菜单，请选择“存储图像”。",
    preview: "查看指南图片",
    hint: "您也可以长按下方图片保存。",
    error: "无法生成图片，请截屏保存。",
    title: "面诊前的准备",
    items: [
      ["问题和需求", "请提前详细记录所有想咨询的问题和您的具体需求。"],
      ["参考照片", "请带上可供手术参考的明星照片或您本人10年前的照片。"],
      ["治疗和手术史", "请事先详细记录您以往接受过的所有治疗和手术，避免遗漏。"],
    ],
    ahead: "为保护您的隐私，请在面诊时携带上述资料，不要提前通过 KakaoTalk 或短信发送。如有预约问题，请拨打下方电话。",
    parking: "停车指南",
    parkingNotes: [
      "楼内停车免费。",
      "本楼使用机械式停车设备，需自行停车，不提供代客泊车服务。",
      "车位已满时无法进入停车塔，大型车辆也无法进入。请使用附近的收费停车场。",
    ],
    contact: "预约变更及其他咨询",
  },
  ru: {
    save: "Сохранить памятку о визите и парковке",
    saveHint: "Если откроется меню «Поделиться», выберите «Сохранить изображение».",
    preview: "Посмотреть изображение",
    hint: "Чтобы сохранить изображение, можно также нажать на него и удерживать.",
    error: "Не удалось создать изображение. Сделайте снимок экрана.",
    title: "Подготовка к консультации",
    items: [
      ["Вопросы и пожелания", "Заранее подробно запишите все ваши вопросы и пожелания."],
      ["Фотографии", "Принесите фото знаменитости в качестве ориентира для операции или свою фотографию десятилетней давности."],
      ["Процедуры и операции", "Подробно запишите все процедуры и операции, которые вы проходили ранее."],
    ],
    ahead: "Для защиты вашей конфиденциальности принесите эти материалы на консультацию, не отправляя их заранее через KakaoTalk или СМС. По вопросам записи звоните по указанному ниже номеру.",
    parking: "Парковка",
    parkingNotes: [
      "Парковка в здании бесплатная.",
      "На механизированной парковке нужно парковаться самостоятельно. Услуги парковщика не предоставляются.",
      "Если мест нет или у вас крупногабаритный автомобиль, въезд на парковку невозможен. Воспользуйтесь ближайшей платной стоянкой.",
    ],
    contact: "Перенос записи и другие вопросы",
  },
} as const;

export type Guide = (typeof guides)[Lang];

export default function VisitGuide({ lang }: { lang: Lang }) {
  const guide = guides[lang];
  const clinic = lang === "ko" ? BUSINESS : foreignText(lang).site;
  const phone = clinic.phone;
  return (
    <div className="my-5 space-y-5 border-y border-[var(--line)] py-5 text-left text-[0.88rem] leading-relaxed text-[var(--ink-soft)]">
      <SaveGuideImage guide={guide} lang={lang} clinicName={clinic.name} phone={phone} />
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
