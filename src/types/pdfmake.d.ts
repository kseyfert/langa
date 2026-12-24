// pdfmake 0.3 своих типов не везёт, а @types/pdfmake — для 0.2. Здесь — только то, чем пользуется pdf.ts.
declare module 'pdfmake' {
    type FontFiles = { normal: string; bold: string; italics: string; bolditalics: string };
    const pdfmake: {
        setFonts(fonts: Record<string, FontFiles>): void;
        setUrlAccessPolicy(callback: (url: string) => boolean): void;
        setLocalAccessPolicy(callback: (path: string) => boolean): void;
        createPdf(doc: object): { getBuffer(): Promise<Buffer> };
    };
    export default pdfmake;
}
