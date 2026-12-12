import * as xb from 'xrblocks';

export interface SpatialKeyboardCallbacks {
  onChar: (text: string) => void;
  onBackspace: () => void;
  onClear: () => void;
  onEnter: () => void;
  onClose: () => void;
}

const ALPHA_ROWS: string[][] = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm', '.', '/', '-'],
];

const SYMBOL_ROWS: string[][] = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  [':', '/', '.', '?', '&', '=', '_', '-', '#', '@'],
  ['chrome://', 'https://', '.org', '.com', '.dev'],
];

/**
 * Floating ergonomic 3D QWERTY + URL virtual keyboard built as an `xb.UICard`
 * for Quest 3S Touch Plus controllers and pinch hand-tracking.
 */
export class SpatialKeyboard extends xb.UICard {
  private callbacks: SpatialKeyboardCallbacks;
  private shiftActive = false;
  private symbolMode = false;
  private keyButtons: Array<{button: xb.UIButton; row: number; col: number}> = [];
  private shiftButton!: xb.UIButton;
  private modeButton!: xb.UIButton;
  private previewText!: xb.UIText;
  private rowsContainer!: xb.UIPanel;

  constructor(callbacks: SpatialKeyboardCallbacks) {
    super({
      size: {width: 0.78, height: 'auto'},
      manipulation: true,
      edge: true,
      style: {
        flexDirection: 'column',
        gap: 8,
        padding: 14,
        borderRadius: 20,
        backgroundColor: 'rgba(18, 22, 32, 0.94)',
        borderWidth: 1.5,
        borderColor: 'rgba(138, 168, 224, 0.28)',
      },
    });
    this.name = 'Spatial virtual keyboard';
    this.callbacks = callbacks;
    this.buildLayout();
  }

  setPreviewText(text: string): void {
    this.previewText.text = text ? text : 'Type URL or search query...';
  }

  private buildLayout(): void {
    this.previewText = new xb.UIText({
      text: 'Type URL or search query...',
      pointerEvents: 'none',
      style: {
        flexGrow: 1,
        fontSize: 16,
        color: '#dbe7ff',
        overflow: 'hidden',
      },
    });

    const header = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        paddingLeft: 10,
        paddingRight: 6,
        paddingTop: 6,
        paddingBottom: 6,
        borderRadius: 12,
        backgroundColor: 'rgba(255,255,255,0.06)',
      },
      children: [
        new xb.UIIcon({
          icon: 'keyboard',
          pointerEvents: 'none',
          style: {width: 20, height: 20, color: '#7ea6ff', flexShrink: 0},
        }),
        this.previewText,
        new xb.UIButton({
          label: 'Clear',
          ariaLabel: 'Clear omnibox input',
          style: {
            height: 32,
            paddingLeft: 10,
            paddingRight: 10,
            fontSize: 13,
            borderRadius: 8,
            backgroundColor: 'rgba(255,255,255,0.08)',
            color: '#d4dce8',
          },
          onClick: () => this.callbacks.onClear(),
        }),
        new xb.UIButton({
          icon: 'close',
          ariaLabel: 'Close virtual keyboard',
          style: {
            width: 32,
            height: 32,
            padding: 0,
            borderRadius: 8,
            backgroundColor: 'rgba(255,255,255,0.08)',
            color: '#e2e8f0',
          },
          onClick: () => this.callbacks.onClose(),
        }),
      ],
    });

    this.rowsContainer = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'column',
        gap: 6,
      },
    });

    this.shiftButton = new xb.UIButton({
      label: 'Shift',
      ariaLabel: 'Toggle uppercase shift',
      style: {
        height: 40,
        paddingLeft: 12,
        paddingRight: 12,
        fontSize: 14,
        borderRadius: 10,
        backgroundColor: 'rgba(255,255,255,0.1)',
        color: '#e5ecf8',
      },
      onClick: () => {
        this.shiftActive = !this.shiftActive;
        this.rebuildKeyRows();
      },
    });

    this.modeButton = new xb.UIButton({
      label: '123 / URL',
      ariaLabel: 'Toggle symbols and URL shortcuts',
      style: {
        height: 40,
        paddingLeft: 12,
        paddingRight: 12,
        fontSize: 14,
        borderRadius: 10,
        backgroundColor: 'rgba(255,255,255,0.1)',
        color: '#e5ecf8',
      },
      onClick: () => {
        this.symbolMode = !this.symbolMode;
        this.modeButton.label = this.symbolMode ? 'ABC' : '123 / URL';
        this.rebuildKeyRows();
      },
    });

    const bottomRow = new xb.UIPanel({
      style: {
        width: '100%',
        flexDirection: 'row',
        gap: 6,
        alignItems: 'center',
      },
      children: [
        this.modeButton,
        this.shiftButton,
        new xb.UIButton({
          label: 'Space',
          ariaLabel: 'Space',
          style: {
            flexGrow: 1,
            height: 40,
            fontSize: 14,
            borderRadius: 10,
            backgroundColor: 'rgba(255,255,255,0.1)',
            color: '#f1f5f9',
          },
          onClick: () => this.callbacks.onChar(' '),
        }),
        new xb.UIButton({
          label: '.com',
          ariaLabel: 'Insert dot com',
          style: {
            height: 40,
            paddingLeft: 10,
            paddingRight: 10,
            fontSize: 14,
            borderRadius: 10,
            backgroundColor: 'rgba(79, 140, 255, 0.22)',
            color: '#b8d4ff',
          },
          onClick: () => this.callbacks.onChar('.com'),
        }),
        new xb.UIButton({
          icon: 'backspace',
          ariaLabel: 'Backspace',
          style: {
            width: 52,
            height: 40,
            padding: 0,
            borderRadius: 10,
            backgroundColor: 'rgba(255,255,255,0.12)',
            color: '#f1f5f9',
          },
          onClick: () => this.callbacks.onBackspace(),
        }),
        new xb.UIButton({
          label: 'Go',
          icon: 'keyboard_return',
          ariaLabel: 'Navigate or search',
          style: {
            height: 40,
            paddingLeft: 16,
            paddingRight: 16,
            fontSize: 15,
            fontWeight: 'bold',
            borderRadius: 10,
            backgroundColor: '#3b82f6',
            color: '#ffffff',
          },
          onClick: () => this.callbacks.onEnter(),
        }),
      ],
    });

    this.add(header, this.rowsContainer, bottomRow);
    this.rebuildKeyRows();
  }

  private rebuildKeyRows(): void {
    // Clear existing row children cleanly
    while (this.rowsContainer.children.length > 0) {
      this.rowsContainer.remove(this.rowsContainer.children[0]);
    }
    this.keyButtons = [];

    this.shiftButton.style.backgroundColor = this.shiftActive
      ? 'rgba(79, 140, 255, 0.5)'
      : 'rgba(255,255,255,0.1)';

    const layout = this.symbolMode ? SYMBOL_ROWS : ALPHA_ROWS;
    layout.forEach((rowKeys, rowIdx) => {
      const rowPanel = new xb.UIPanel({
        style: {
          width: '100%',
          flexDirection: 'row',
          justifyContent: 'center',
          gap: 6,
        },
        children: rowKeys.map((rawKey, colIdx) => {
          const display =
            !this.symbolMode && this.shiftActive && rawKey.length === 1
              ? rawKey.toUpperCase()
              : rawKey;
          const btn = new xb.UIButton({
            label: display,
            ariaLabel: `Key ${display}`,
            style: {
              flexGrow: 1,
              height: 40,
              paddingLeft: 4,
              paddingRight: 4,
              fontSize: display.length > 2 ? 13 : 16,
              fontWeight: 'medium',
              borderRadius: 10,
              backgroundColor: 'rgba(255, 255, 255, 0.09)',
              color: '#f8fafc',
              ':hover': {backgroundColor: 'rgba(104, 156, 255, 0.36)'},
              ':active': {backgroundColor: 'rgba(79, 140, 255, 0.65)'},
            },
            onClick: () => {
              this.callbacks.onChar(display);
              if (this.shiftActive && !this.symbolMode) {
                this.shiftActive = false;
                this.rebuildKeyRows();
              }
            },
          });
          this.keyButtons.push({button: btn, row: rowIdx, col: colIdx});
          return btn;
        }),
      });
      this.rowsContainer.add(rowPanel);
    });
  }
}
