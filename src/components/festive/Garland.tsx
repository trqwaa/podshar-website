import css from './festive.module.css';

/**
 * Гирлянда под шапкой: провод и четыре цвета лампочек, каждый цвет — один
 * элемент на всю ширину (`festive.module.css`). Ни картинки, ни своего
 * скрипта: повесили — мигает сама. Вешает её `Festive.tsx`.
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
