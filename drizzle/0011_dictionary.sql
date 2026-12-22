CREATE TABLE "dictionary_entries" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "dictionary_entries_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"token" text NOT NULL,
	"source_text" text NOT NULL,
	"type" text NOT NULL,
	"meaning_en" text NOT NULL,
	"meaning_ru" text NOT NULL,
	"transcription" text NOT NULL,
	"audio" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"youglish_query" text NOT NULL,
	"examples" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"model" text NOT NULL,
	"prompt_version" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dictionary_entries_type_check" CHECK ("dictionary_entries"."type" in ('noun', 'verb', 'adjective', 'adverb', 'phrasal_verb', 'collocation', 'idiom', 'phrase', 'other'))
);
--> statement-breakpoint
-- Дописано вручную: drizzle-kit не генерирует триггеры и RLS.
CREATE TRIGGER dictionary_entries_touch BEFORE UPDATE ON public.dictionary_entries
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
--> statement-breakpoint
-- Словарик читает и пишет только сервер.
ALTER TABLE public.dictionary_entries ENABLE ROW LEVEL SECURITY;
