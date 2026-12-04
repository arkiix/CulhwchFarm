import { MouseEvent, PointerEvent, useRef } from 'react';

function isBackdrop(event: MouseEvent<HTMLDialogElement>) {
    if (event.target !== event.currentTarget) return false;

    // Both the backdrop and the dialog's padding target the dialog element.
    const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
    return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
}

export function useDialogBackdrop(dismiss: () => void) {
    const pressedBackdrop = useRef(false);

    return {
        onPointerDown(event: PointerEvent<HTMLDialogElement>) {
            pressedBackdrop.current = event.button === 0 && isBackdrop(event);
        },
        onClick(event: MouseEvent<HTMLDialogElement>) {
            const shouldDismiss = pressedBackdrop.current && isBackdrop(event);
            pressedBackdrop.current = false;
            if (shouldDismiss) dismiss();
        },
    };
}
