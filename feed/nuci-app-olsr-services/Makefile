# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk

NUCI_APP_ID:=olsr-services
NUCI_APP_TITLE:=NuCI app: OLSR announced services (nameservice)
NUCI_APP_DEPENDS:=+nuci-app-olsr +olsrd +olsrd-mod-nameservice
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
