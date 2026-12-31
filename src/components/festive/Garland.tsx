import css from './festive.module.css';

/**
 * Гирлянда под шапкой: провод и четыре цвета лампочек, каждый цвет — один
 * элемент на всю ширину (`festive.module.css`). Ни скрипта, ни картинки:
 * рисуется на сервере и мигает сама. Родителю нужен `position`.
 */
export function Garland() {
  return (
    <div aria-hidden="true" className={css.garland}>
      <span className={css.wire} />
      <span className={css.red} />
      <span className={css.gold} />
      <span className={css.green} />
      <span className={css.blue} />
    </div>
  );
}
