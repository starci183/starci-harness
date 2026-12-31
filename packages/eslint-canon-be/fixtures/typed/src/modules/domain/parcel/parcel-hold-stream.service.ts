/** A business service whose name spells a port: it holds no lock. */
export class ParcelHoldStreamService {
    over(stream: string): string {
        return stream
    }
}
