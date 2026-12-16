:{{listen}} {
    @api path {{paths}}
    handle @api {
        reverse_proxy host.docker.internal:{${{apiPort}}}
    }
    handle {
        reverse_proxy host.docker.internal:{${{appPort}}}
    }
}
