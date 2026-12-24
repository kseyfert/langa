CREATE TABLE "article_answers" (
	"unit_id" bigint NOT NULL,
	"key" text NOT NULL,
	"value" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "article_answers_unit_id_key_pk" PRIMARY KEY("unit_id","key")
);
--> statement-breakpoint
ALTER TABLE "article_answers" ADD CONSTRAINT "article_answers_unit_id_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."units"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
-- Дописано вручную: drizzle-kit не генерирует триггеры и RLS.
CREATE TRIGGER article_answers_touch BEFORE UPDATE ON public.article_answers
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
--> statement-breakpoint
-- Ответы читает и пишет только сервер.
ALTER TABLE public.article_answers ENABLE ROW LEVEL SECURITY;
