// 대기 화면(useIdleAirshot)의 크로스페이드 덮개와, 대기 중 지도를 덮어 한 번의 클릭으로 끝내는 단추(그 클릭은 건물을 고르지 않는다).
// CampusCanvas 바로 뒤에 두어 지도와 같은 자리에 겹친다.
export function AirshotLayer({ airshot }) {
  return (
    <>
      <canvas ref={airshot.overlayRef} hidden data-qa="airshot-crossfade"
        className="pointer-events-none absolute inset-0 z-0 h-full w-full" />
      {airshot.active && (
        <button type="button" data-qa="airshot-exit" aria-label="대기 화면 끝내기" onClick={() => airshot.exit()}
          className="absolute inset-0 z-0 flex cursor-pointer items-end justify-center bg-transparent pb-24">
          <span className="rounded-control border border-hairline bg-surface-1 px-3 py-1.5 text-caption text-ink shadow-popover">
            화면을 누르면 돌아갑니다
          </span>
        </button>
      )}
    </>
  );
}
