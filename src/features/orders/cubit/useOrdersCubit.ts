import { useEffect, useState, useSyncExternalStore } from 'react';
import type { OwnerStoreScope } from '../../store/domain/ownership';
import { getOrders, updateOrderStatus } from '../api/order.api';
import { OrdersCubit, type OrdersRepository, type OrdersState } from './ordersCubit';

const defaultRepository: OrdersRepository = {
  getOrders: (scope, query, signal) => getOrders(scope, query, signal),
  updateOrderStatus: (scope, id, status, signal) =>
    updateOrderStatus(scope, id, status, signal),
};

/**
 * React binding for {@link OrdersCubit}. Creates one Cubit per mounted page,
 * binds the verified Owner scope, and re-renders on every emitted state.
 */
export function useOrdersCubit(
  scope: OwnerStoreScope | null,
  repository: OrdersRepository = defaultRepository,
): { state: OrdersState; cubit: OrdersCubit } {
  const [cubit] = useState(() => new OrdersCubit(repository));

  useEffect(() => {
    cubit.setScope(scope);
  }, [cubit, scope]);

  useEffect(() => {
    return () => cubit.dispose();
  }, [cubit]);

  const state = useSyncExternalStore(cubit.subscribe, cubit.getState, cubit.getState);

  return { state, cubit };
}
