import { PlanId } from '@casso-ar/shared-types';
import { motion, useReducedMotion } from 'framer-motion';
import { Check } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { usePlans } from '@/features/plans/hooks/use-plans';
import { PLAN_FEATURE_COPY, PLAN_LABELS } from '@/features/plans/plans-data';
import { formatPlanPrice, formatVND } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  FADE_UP_ITEM_VARIANTS,
  HOVER_SCALE,
  STAGGER_CONTAINER_VARIANTS,
  VIEWPORT_ONCE,
} from '../motion-variants';

const numberFormatter = new Intl.NumberFormat('vi-VN');

export function PricingSection() {
  const { data: plans, isError, isLoading } = usePlans();
  const reducedMotion = useReducedMotion();

  return (
    <section
      id="bang-gia"
      tabIndex={-1}
      className="scroll-mt-24 bg-muted/20 py-16 outline-none sm:py-20"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Gói dịch vụ linh hoạt
          </h2>
          <p className="mt-4 text-lg text-muted-foreground text-pretty">
            Bắt đầu miễn phí và nâng cấp khi nhu cầu quản lý tăng lên.
          </p>
        </div>

        <div aria-live="polite" aria-busy={isLoading}>
          {isLoading ? (
            <>
              <p className="sr-only">Đang tải bảng giá…</p>
              <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {Array.from({ length: 4 }, (_, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: static loading cards never reorder
                  <Card key={index} className="flex flex-col">
                    <CardHeader className="space-y-3">
                      <Skeleton className="h-6 w-28" />
                      <Skeleton className="h-8 w-32" />
                    </CardHeader>
                    <CardContent className="flex flex-1 flex-col gap-3">
                      <Skeleton className="h-4 w-full" />
                      <Skeleton className="h-4 w-5/6" />
                      <Skeleton className="h-4 w-4/5" />
                      <Skeleton className="mt-auto h-11 w-full" />
                    </CardContent>
                  </Card>
                ))}
              </div>
            </>
          ) : isError ? (
            <div
              role="alert"
              className="mx-auto mt-10 max-w-xl rounded-xl border border-destructive/20 bg-destructive/5 p-6 text-center text-base text-muted-foreground"
            >
              Không thể tải bảng giá. Vui lòng thử lại sau.
            </div>
          ) : (
            <motion.div
              className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4"
              initial={reducedMotion ? false : 'hidden'}
              whileInView={reducedMotion ? undefined : 'visible'}
              viewport={VIEWPORT_ONCE}
              variants={STAGGER_CONTAINER_VARIANTS}
            >
              {plans?.map((plan) => {
                const isHighlighted = plan.planId === PlanId.BUSINESS;
                const quantitativeBullets = [
                  `${numberFormatter.format(plan.receivableMonthlyLimit)} khoản phải thu/tháng`,
                  `${plan.bankConnectionLimit} kết nối ngân hàng`,
                  `${numberFormatter.format(plan.copilotChatMonthlyLimit)} lượt hỏi đáp/tháng`,
                ];
                const allFeatures = [
                  ...quantitativeBullets,
                  ...PLAN_FEATURE_COPY[plan.planId],
                ];

                return (
                  <motion.div
                    key={plan.planId}
                    variants={FADE_UP_ITEM_VARIANTS}
                    whileHover={reducedMotion ? undefined : HOVER_SCALE}
                  >
                    <Card
                      className={cn(
                        'relative flex h-full flex-col bg-card shadow-card',
                        isHighlighted
                          ? 'border-primary shadow-raised ring-1 ring-primary/20'
                          : 'border-border/70',
                      )}
                    >
                      {isHighlighted ? (
                        <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                          <Badge className="bg-primary text-primary-foreground">
                            Phổ biến nhất
                          </Badge>
                        </div>
                      ) : null}
                      <CardHeader className="pb-4">
                        <CardTitle className="text-lg">
                          {PLAN_LABELS[plan.planId]}
                        </CardTitle>
                        <div className="mt-2 flex flex-wrap items-baseline">
                          <span className="text-[1.75rem] font-bold leading-none tracking-tight tabular-nums lg:text-2xl xl:text-[1.75rem]">
                            {plan.priceVnd > 0
                              ? formatPlanPrice(plan.priceVnd)
                              : formatVND(0)}
                          </span>
                          {plan.priceVnd > 0 ? (
                            <span className="text-base text-muted-foreground">
                              /tháng
                            </span>
                          ) : null}
                        </div>
                      </CardHeader>
                      <CardContent className="flex flex-1 flex-col">
                        <ul className="mb-6 flex-1 space-y-2.5">
                          {allFeatures.map((feature) => (
                            <li
                              key={feature}
                              className="flex items-start gap-2 text-base"
                            >
                              <Check
                                className="mt-1 size-4 shrink-0 text-primary"
                                aria-hidden="true"
                              />
                              <span>{feature}</span>
                            </li>
                          ))}
                        </ul>
                        <Button
                          variant={isHighlighted ? 'default' : 'outline'}
                          className="min-h-11 w-full"
                          asChild
                        >
                          <Link to="/signup">Dùng thử miễn phí</Link>
                        </Button>
                      </CardContent>
                    </Card>
                  </motion.div>
                );
              })}
            </motion.div>
          )}
        </div>
      </div>
    </section>
  );
}
